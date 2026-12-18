import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  PUBLISHED_POLICY_KEYS,
  type PolicyCatalog,
  type PolicyCatalogResponse,
  type PolicyKey,
  type PolicyPublishPayload,
  type PolicyPublishedUpdate,
  type PolicyStatus,
  type PolicyVersions,
  type PolicyVersionsData,
  type PublishedPolicyKey,
  type User,
} from '@common';
import { POLICY_PUBLISH_MAX_AGE_MS, POLICY_PUBLISH_SECRET, USERS_COLLECTION } from '../../env';
import { getAllPolicies, getPolicyByKey, insertPolicyRevision, upsertPolicy } from './repository';
import { getCollection, trackMongoOperation, type PolicyDocument } from '../../lib/db/internal';
import { buildPolicyUpdateEmail, isEmailSendingConfigured, sendEmail } from '../../lib/email';
import { createLogger } from '../../lib/logger';

const log = createLogger('policies');
const EMAIL_BATCH_SIZE = 10;

function hashPolicyContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function indexPoliciesByKey(docs: PolicyDocument[]): Partial<Record<PublishedPolicyKey, PolicyDocument>> {
  const byKey: Partial<Record<PublishedPolicyKey, PolicyDocument>> = {};
  for (const doc of docs) {
    byKey[doc.key] = doc;
  }
  return byKey;
}

export async function getPolicyCatalog(): Promise<PolicyCatalogResponse | null> {
  const docs = await getAllPolicies();
  const byKey = indexPoliciesByKey(docs);

  for (const key of PUBLISHED_POLICY_KEYS) {
    if (!byKey[key]) return null;
  }

  const catalog = {} as PolicyCatalog;
  let latestPublishedAt = 0;

  for (const key of PUBLISHED_POLICY_KEYS) {
    const doc = byKey[key]!;
    catalog[key] = {
      version: doc.version,
      updatedDate: doc.updatedDate,
      content: doc.content,
    };
    const ts = doc.publishedAt instanceof Date ? doc.publishedAt.getTime() : new Date(doc.publishedAt).getTime();
    if (Number.isFinite(ts) && ts > latestPublishedAt) {
      latestPublishedAt = ts;
    }
  }

  return {
    generatedAt: (latestPublishedAt > 0 ? new Date(latestPublishedAt) : new Date()).toISOString(),
    policies: catalog,
  };
}

export async function getPolicyData(): Promise<PolicyVersionsData | null> {
  const docs = await getAllPolicies();
  const byKey = indexPoliciesByKey(docs);
  const tos = byKey.tos;
  const privacy = byKey.privacy;
  if (!tos || !privacy) return null;

  return {
    versions: {
      tos: tos.version,
      privacy: privacy.version,
    },
    updatedDates: {
      tos: tos.updatedDate,
      privacy: privacy.updatedDate,
    },
  };
}

export async function getPolicyVersions(): Promise<PolicyVersions | null> {
  const data = await getPolicyData();
  return data?.versions ?? null;
}

export async function getPolicyStatus(user: User): Promise<PolicyStatus | null> {
  const data = await getPolicyData();
  if (!data) return null;

  const accepted = user.policyAgreements ?? {};
  const pending: PolicyKey[] = [];

  if (accepted.tos !== data.versions.tos) pending.push('tos');
  if (accepted.privacy !== data.versions.privacy) pending.push('privacy');

  return {
    upToDate: pending.length === 0,
    pending,
    current: data.versions,
    updatedDates: data.updatedDates,
    accepted: {
      tos: accepted.tos,
      privacy: accepted.privacy,
    },
  };
}

export type SignatureVerificationResult =
  | { ok: true }
  | { ok: false; status: 400 | 401 | 503; error: string };

export function verifyPolicyPublishSignature(
  rawBody: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  secret: string = POLICY_PUBLISH_SECRET,
  nowMs: number = Date.now(),
): SignatureVerificationResult {
  if (!secret) {
    return { ok: false, status: 503, error: 'policy publishing is not configured' };
  }

  if (!timestampHeader || !signatureHeader) {
    return { ok: false, status: 401, error: 'missing signature headers' };
  }

  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp) || Math.abs(nowMs - timestamp) > POLICY_PUBLISH_MAX_AGE_MS) {
    return { ok: false, status: 401, error: 'expired or invalid timestamp' };
  }

  if (!signatureHeader.startsWith('sha256=')) {
    return { ok: false, status: 401, error: 'invalid signature format' };
  }

  const providedHex = signatureHeader.slice('sha256='.length).trim();
  if (!/^[0-9a-f]{64}$/i.test(providedHex)) {
    return { ok: false, status: 401, error: 'invalid signature' };
  }

  const expected = createHmac('sha256', secret).update(`${timestampHeader}.${rawBody}`).digest();
  const provided = Buffer.from(providedHex, 'hex');
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return { ok: false, status: 401, error: 'invalid signature' };
  }

  return { ok: true };
}

export class InvalidPolicyPayloadError extends Error {}

export async function publishPolicies(
  payload: PolicyPublishPayload,
): Promise<{ changed: PolicyPublishedUpdate[]; catalog: PolicyCatalogResponse }> {
  if (!payload || typeof payload !== 'object' || !payload.policies || typeof payload.policies !== 'object') {
    throw new InvalidPolicyPayloadError('policies object is required');
  }

  const now = new Date();
  const changed: PolicyPublishedUpdate[] = [];
  const catalogEntries = {} as PolicyCatalog;

  for (const key of PUBLISHED_POLICY_KEYS) {
    const incoming = payload.policies[key];
    if (!incoming || typeof incoming !== 'object') {
      throw new InvalidPolicyPayloadError(`missing policy "${key}"`);
    }

    const content = typeof incoming.content === 'string' ? incoming.content : '';
    const updatedDate =
      typeof incoming.updated_date_formatted === 'string'
        ? incoming.updated_date_formatted.trim()
        : '';

    if (!content.trim()) {
      throw new InvalidPolicyPayloadError(`policy "${key}" content is required`);
    }
    if (!updatedDate) {
      throw new InvalidPolicyPayloadError(`policy "${key}" updated_date_formatted is required`);
    }

    const parsedUpdatedAt = incoming.updated_at ? new Date(incoming.updated_at) : now;
    const updatedAt = Number.isNaN(parsedUpdatedAt.getTime()) ? now : parsedUpdatedAt;
    const contentHash = hashPolicyContent(content);
    const existing = await getPolicyByKey(key);

    if (existing && existing.contentHash === contentHash) {
      catalogEntries[key] = {
        version: existing.version,
        updatedDate: existing.updatedDate,
        content: existing.content,
      };
      continue;
    }

    const version = existing ? existing.version + 1 : 1;
    const material = key === 'tos' || key === 'privacy';
    const doc: PolicyDocument = {
      key,
      version,
      content,
      contentHash,
      updatedDate,
      updatedAt,
      publishedAt: now,
    };

    await upsertPolicy(doc);
    await insertPolicyRevision({ ...doc, material });

    changed.push({ key, version, updatedDate, material });
    catalogEntries[key] = {
      version,
      updatedDate,
      content,
    };
  }

  return {
    changed,
    catalog: {
      generatedAt: now.toISOString(),
      policies: catalogEntries,
    },
  };
}

export async function notifyUsersOfMaterialPolicyUpdate(
  changed: PolicyPublishedUpdate[],
): Promise<{ sent: number; failed: number }> {
  const materialUpdates = changed.filter((item) => item.material);
  if (materialUpdates.length === 0) {
    return { sent: 0, failed: 0 };
  }

  if (!isEmailSendingConfigured()) {
    log.warn({ count: materialUpdates.length }, 'skipping policy update emails (RESEND_API_KEY missing)');
    return { sent: 0, failed: 0 };
  }

  const usersCol = await getCollection('users');
  trackMongoOperation('find', USERS_COLLECTION);
  const recipients = await usersCol
    .find(
      { email: { $type: 'string' }, emailVerifiedAt: { $exists: true } },
      { projection: { email: 1 } },
    )
    .toArray();

  const emails = recipients
    .map((user) => user.email)
    .filter((email): email is string => typeof email === 'string' && email.length > 0);

  if (emails.length === 0) {
    return { sent: 0, failed: 0 };
  }

  const template = buildPolicyUpdateEmail({ policies: materialUpdates });
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < emails.length; i += EMAIL_BATCH_SIZE) {
    const batch = emails.slice(i, i + EMAIL_BATCH_SIZE);
    const results = await Promise.all(
      batch.map((to) =>
        sendEmail({
          to,
          subject: template.subject,
          html: template.html,
          text: template.text,
        }).catch(() => ({ sent: false as const })),
      ),
    );
    for (const result of results) {
      if (result.sent) sent += 1;
      else failed += 1;
    }
  }

  log.info({ sent, failed, policies: materialUpdates.map((p) => `${p.key}@v${p.version}`) }, 'sent material policy update emails');
  return { sent, failed };
}
