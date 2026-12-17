import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { PublishedPolicyKey } from '@common';
import type { PolicyDocument, PolicyRevisionDocument } from './db/policies';

const storedPolicies = new Map<PublishedPolicyKey, PolicyDocument>();
const storedRevisions: PolicyRevisionDocument[] = [];

mock.module('./db/policies', () => ({
  getAllPolicies: async () => [...storedPolicies.values()],
  getPolicyByKey: async (key: PublishedPolicyKey) => storedPolicies.get(key) ?? null,
  upsertPolicy: async (doc: PolicyDocument) => {
    storedPolicies.set(doc.key, doc);
  },
  insertPolicyRevision: async (doc: PolicyRevisionDocument) => {
    storedRevisions.push(doc);
  },
}));

const {
  getPolicyCatalog,
  getPolicyStatus,
  publishPolicies,
  verifyPolicyPublishSignature,
} = await import('./policies');

function signPayload(body: string, secret: string, timestamp: number): string {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `sha256=${digest}`;
}

describe('verifyPolicyPublishSignature', () => {
  test('accepts valid HMAC signature within timestamp window', () => {
    const body = '{"policies":{}}';
    const secret = 'test-secret';
    const now = 1_700_000_000_000;
    const signature = signPayload(body, secret, now);

    expect(verifyPolicyPublishSignature(body, String(now), signature, secret, now)).toEqual({ ok: true });
  });

  test('rejects expired timestamps and tampered bodies', () => {
    const body = '{"policies":{}}';
    const secret = 'test-secret';
    const now = 1_700_000_000_000;
    const signature = signPayload(body, secret, now);

    expect(verifyPolicyPublishSignature(body, String(now - 600_000), signature, secret, now)).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(verifyPolicyPublishSignature('{"policies":{"tos":{}}}', String(now), signature, secret, now)).toMatchObject({
      ok: false,
      status: 401,
    });
  });

  test('returns 503 when secret is not configured', () => {
    expect(verifyPolicyPublishSignature('{}', '1000', 'sha256=abcd', '', 1000)).toMatchObject({
      ok: false,
      status: 503,
    });
  });
});

describe('publishPolicies', () => {
  beforeEach(() => {
    storedPolicies.clear();
    storedRevisions.length = 0;
  });

  test('assigns version 1 on first publish and only bumps changed policies', async () => {
    const first = await publishPolicies({
      policies: {
        tos: { content: '# Terms v1', updated_date_formatted: 'December 2026' },
        privacy: { content: '# Privacy v1', updated_date_formatted: 'December 2026' },
        refund: { content: '# Refund v1', updated_date_formatted: 'December 2026' },
      },
    });

    expect(first.changed).toEqual([
      { key: 'tos', version: 1, updatedDate: 'December 2026', material: true },
      { key: 'privacy', version: 1, updatedDate: 'December 2026', material: true },
      { key: 'refund', version: 1, updatedDate: 'December 2026', material: false },
    ]);
    expect(storedRevisions).toHaveLength(3);

    const second = await publishPolicies({
      policies: {
        tos: { content: '# Terms v1', updated_date_formatted: 'December 2026' },
        privacy: { content: '# Privacy v2', updated_date_formatted: 'December 17, 2026' },
        refund: { content: '# Refund v1', updated_date_formatted: 'December 2026' },
      },
    });

    expect(second.changed).toEqual([
      { key: 'privacy', version: 2, updatedDate: 'December 17, 2026', material: true },
    ]);
    expect(storedRevisions).toHaveLength(4);

    const catalog = await getPolicyCatalog();
    expect(catalog?.policies.tos.version).toBe(1);
    expect(catalog?.policies.privacy.version).toBe(2);
    expect(catalog?.policies.refund.version).toBe(1);

    const status = await getPolicyStatus({
      uuid: 'u1',
      username: 'alice',
      role: 'user',
      auth: {},
      createdAt: new Date(),
      lastActive: new Date(),
      policyAgreements: { tos: 1, privacy: 1 },
    });
    expect(status?.upToDate).toBe(false);
    expect(status?.pending).toEqual(['privacy']);
  });
});
