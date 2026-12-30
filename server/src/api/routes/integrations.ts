import { json, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import {
  claimSmsQuota,
  createIntegration,
  createSmsCode,
  deleteIntegration,
  deleteSmsCodesForIntegration,
  getIntegrationById,
  getIntegrationsForTeamId,
  getLatestSmsCodeForIntegration,
  getSmsUsage,
  incrementSmsCodeAttempts,
  markSmsCodeUsed,
  refundSmsQuota,
  updateIntegration,
} from '../../lib/db';
import { canManageTeam } from '../../lib/db/teams';
import { parseName } from '../../lib/deviceValidation';
import {
  getTeamMaxSmsNumbers,
  getTeamSmsLimit,
  requireAlertsAndWebhooksPlan,
  requireSmsAlertingPlan,
  teamSupportsSmsAlerting,
} from '../../lib/planAccess';
import { SMS_CODE_TTL_MINUTES, SMS_CODE_TTL_MS } from '../../env';
import {
  generateSmsCode,
  hashSmsCode,
  normalizeAustralianMobile,
  sendSms,
} from '../../lib/sms';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';
import { getTeamContext } from '../../lib/teamContext';
import { publishDataUpdateToScope } from '../../lib/dataRealtime';
import { postToPinnedWebhook, validateWebhookUrl } from '../../lib/webhookUrl';
import type { Integration, IntegrationProvider, SmsUsageSummary, Team, User } from '@common';

const WEBHOOK_TIMEOUT_MS = 10_000;
const SMS_RESEND_COOLDOWN_MS = 60_000;
const SMS_MAX_VERIFY_ATTEMPTS = 5;

const PROVIDERS: readonly IntegrationProvider[] = ['discord', 'slack', 'webhook', 'sms'];

function parseProvider(value: unknown): IntegrationProvider | null {
  if (typeof value !== 'string') return null;
  if (!(PROVIDERS as readonly string[]).includes(value)) return null;
  return value as IntegrationProvider;
}

async function parseUrl(value: unknown): Promise<string | null> {
  const result = await validateWebhookUrl(value);
  return result.ok ? result.url : null;
}

async function buildSmsUsageSummary(
  scopeUuid: string,
  team: Team | null,
  integrations?: Integration[],
): Promise<SmsUsageSummary> {
  const list = integrations ?? await getIntegrationsForTeamId(scopeUuid);
  const usedNumbers = list.filter((item) => item.provider === 'sms').length;
  const usage = await getSmsUsage(scopeUuid);
  return {
    used: usage.used,
    limit: getTeamSmsLimit(team),
    maxNumbers: getTeamMaxSmsNumbers(team),
    usedNumbers,
    periodKey: usage.periodKey,
    periodStart: usage.periodStart.toISOString(),
    periodEnd: usage.periodEnd.toISOString(),
  };
}

const handleListMine = requireAuth(async (_request, user: User) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  const { team, scopeUuid } = await getTeamContext(user);
  const integrations = await getIntegrationsForTeamId(scopeUuid);
  const smsUsage = await buildSmsUsageSummary(scopeUuid, team, integrations);
  return json({ integrations, smsUsage });
});

const handleSmsUsageGet = requireAuth(async (_request, user: User) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  const { team, scopeUuid } = await getTeamContext(user);
  const smsUsage = await buildSmsUsageSummary(scopeUuid, team);
  return json({ smsUsage });
});

const handleCreate = requireAuth(async (request, user: User) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  const { team, scopeUuid } = await getTeamContext(user);
  if (team && !canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const body = await readJsonBody(request);
  const name = parseName(body?.name);
  if (!name) return json({ error: 'invalid name' }, 400);

  const provider = parseProvider(body?.provider);
  if (!provider) return json({ error: 'invalid provider' }, 400);

  const now = new Date();
  let integration: Integration;

  if (provider === 'sms') {
    if (!teamSupportsSmsAlerting(team)) {
      return json({ error: 'SMS alerting requires a Pro or Business plan' }, 403);
    }

    const phoneNumber = normalizeAustralianMobile(body?.phoneNumber);
    if (!phoneNumber) {
      return json({ error: 'invalid Australian mobile number' }, 400);
    }

    const existing = await getIntegrationsForTeamId(scopeUuid);
    const smsCount = existing.filter((item) => item.provider === 'sms').length;
    const maxNumbers = getTeamMaxSmsNumbers(team);
    if (smsCount >= maxNumbers) {
      return json({ error: `Your plan allows up to ${maxNumbers} SMS number${maxNumbers === 1 ? '' : 's'}` }, 403);
    }

    integration = {
      id: crypto.randomUUID(),
      teamId: scopeUuid,
      name,
      provider: 'sms',
      phoneNumber,
      smsVerified: false,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
  } else {
    const webhookUrl = await parseUrl(body?.webhookUrl);
    if (!webhookUrl) return json({ error: 'invalid webhook url' }, 400);

    integration = {
      id: crypto.randomUUID(),
      teamId: scopeUuid,
      name,
      provider,
      webhookUrl,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
  }

  const created = await createIntegration(integration);
  publishDataUpdateToScope(scopeUuid, 'integrations');
  return json({ integration: created }, 201);
});

const handleGet = requireAuth(async (_request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const { scopeUuid } = await getTeamContext(user);
  const integration = await getIntegrationById(id);
  if (!integration) return json({ error: 'not found' }, 404);
  if (integration.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);

  return json({ integration });
});

const handleUpdate = requireAuth(async (request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  const { team, scopeUuid } = await getTeamContext(user);
  if (team && !canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const existing = await getIntegrationById(id);
  if (!existing) return json({ error: 'not found' }, 404);
  if (existing.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);

  const body = await readJsonBody(request);
  const updates: Partial<Integration> = {};

  if (body?.name !== undefined) {
    const name = parseName(body.name);
    if (!name) return json({ error: 'invalid name' }, 400);
    updates.name = name;
  }
  if (body?.provider !== undefined) {
    const provider = parseProvider(body.provider);
    if (!provider) return json({ error: 'invalid provider' }, 400);
    if ((provider === 'sms') !== (existing.provider === 'sms')) {
      return json({ error: 'cannot change integration type between SMS and webhook' }, 400);
    }
    updates.provider = provider;
  }
  if (existing.provider === 'sms') {
    if (body?.phoneNumber !== undefined) {
      if (!teamSupportsSmsAlerting(team)) {
        return json({ error: 'SMS alerting requires a Pro or Business plan' }, 403);
      }
      const phoneNumber = normalizeAustralianMobile(body.phoneNumber);
      if (!phoneNumber) {
        return json({ error: 'invalid Australian mobile number' }, 400);
      }
      if (phoneNumber !== existing.phoneNumber) {
        updates.phoneNumber = phoneNumber;
        updates.smsVerified = false;
        updates.smsVerifiedAt = undefined;
        await deleteSmsCodesForIntegration(id, scopeUuid);
      }
    }
  } else if (body?.webhookUrl !== undefined) {
    const webhookUrl = await parseUrl(body.webhookUrl);
    if (!webhookUrl) return json({ error: 'invalid webhook url' }, 400);
    updates.webhookUrl = webhookUrl;
  }
  if (body?.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') return json({ error: 'invalid enabled' }, 400);
    updates.enabled = body.enabled;
  }

  const updated = await updateIntegration(id, updates);
  if (!updated) return json({ error: 'not found' }, 404);
  publishDataUpdateToScope(scopeUuid, 'integrations');
  return json({ integration: updated });
});

const handleDelete = requireAuth(async (_request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  const { team, scopeUuid } = await getTeamContext(user);
  if (team && !canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const existing = await getIntegrationById(id);
  if (!existing) return json({ error: 'not found' }, 404);
  if (existing.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);

  const deleted = await deleteIntegration(id, scopeUuid);
  if (!deleted) return json({ error: 'not found' }, 404);
  if (existing.provider === 'sms') {
    await deleteSmsCodesForIntegration(id, scopeUuid);
  }
  publishDataUpdateToScope(scopeUuid, 'integrations');
  return json({ deleted: true });
});

const handleSmsSendCode = requireAuth(async (_request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const smsPlanError = await requireSmsAlertingPlan(user);
  if (smsPlanError) return smsPlanError;

  const { team, scopeUuid } = await getTeamContext(user);
  if (team && !canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const integration = await getIntegrationById(id);
  if (!integration) return json({ error: 'not found' }, 404);
  if (integration.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);
  if (integration.provider !== 'sms' || !integration.phoneNumber) {
    return json({ error: 'integration is not an SMS integration' }, 400);
  }
  if (integration.smsVerified) {
    return json({ error: 'phone number is already verified' }, 409);
  }

  const now = Date.now();
  const latest = await getLatestSmsCodeForIntegration(id, scopeUuid);
  if (latest && now - new Date(latest.createdAt).getTime() < SMS_RESEND_COOLDOWN_MS) {
    const retryAfterSec = Math.ceil((SMS_RESEND_COOLDOWN_MS - (now - new Date(latest.createdAt).getTime())) / 1000);
    return json({ error: `Please wait ${retryAfterSec}s before requesting another code` }, 429);
  }

  const limit = getTeamSmsLimit(team);
  const claim = await claimSmsQuota(scopeUuid, limit, 1, new Date(now));
  if (!claim.ok) {
    return json({ error: 'Monthly SMS limit reached' }, 403);
  }

  const code = generateSmsCode();
  const smsResult = await sendSms({
    to: integration.phoneNumber,
    message: `Your Ayphr verification code is ${code}. It expires in ${SMS_CODE_TTL_MINUTES} minutes.`,
    customRef: `verify:${id}`,
  });

  if (!smsResult.ok) {
    await refundSmsQuota(scopeUuid, 1, claim.periodKey, new Date(now));
    return json({ error: smsResult.error }, smsResult.status === 429 ? 429 : 502);
  }

  const expiresAt = new Date(now + SMS_CODE_TTL_MS);
  await deleteSmsCodesForIntegration(id, scopeUuid);
  await createSmsCode({
    codeHash: hashSmsCode(code, id, scopeUuid),
    integrationId: id,
    teamId: scopeUuid,
    phoneNumber: integration.phoneNumber,
    createdAt: new Date(now),
    expiresAt,
    attempts: 0,
  });

  const smsUsage = await buildSmsUsageSummary(scopeUuid, team);
  return json({ sent: true, expiresAt: expiresAt.toISOString(), smsUsage });
});

const handleSmsVerifyCode = requireAuth(async (request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const smsPlanError = await requireSmsAlertingPlan(user);
  if (smsPlanError) return smsPlanError;

  const { team, scopeUuid } = await getTeamContext(user);
  if (team && !canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const body = await readJsonBody(request);
  const rawCode = typeof body?.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(rawCode)) {
    return json({ error: 'invalid verification code' }, 400);
  }

  const integration = await getIntegrationById(id);
  if (!integration) return json({ error: 'not found' }, 404);
  if (integration.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);
  if (integration.provider !== 'sms' || !integration.phoneNumber) {
    return json({ error: 'integration is not an SMS integration' }, 400);
  }

  const latest = await getLatestSmsCodeForIntegration(id, scopeUuid);
  if (!latest || latest.used || latest.phoneNumber !== integration.phoneNumber) {
    return json({ error: 'no active verification code found' }, 400);
  }
  if (new Date(latest.expiresAt).getTime() <= Date.now()) {
    await deleteSmsCodesForIntegration(id, scopeUuid);
    return json({ error: 'verification code expired' }, 400);
  }
  if (latest.attempts >= SMS_MAX_VERIFY_ATTEMPTS) {
    await deleteSmsCodesForIntegration(id, scopeUuid);
    return json({ error: 'too many failed attempts, request a new code' }, 429);
  }

  const candidateHash = hashSmsCode(rawCode, id, scopeUuid);
  if (candidateHash !== latest.codeHash) {
    await incrementSmsCodeAttempts(id, scopeUuid, latest.codeHash);
    return json({ error: 'incorrect verification code' }, 400);
  }

  const marked = await markSmsCodeUsed(id, scopeUuid, latest.codeHash);
  if (!marked) {
    return json({ error: 'verification code already used' }, 409);
  }

  await deleteSmsCodesForIntegration(id, scopeUuid);
  const updated = await updateIntegration(id, {
    smsVerified: true,
    smsVerifiedAt: new Date(),
  });
  if (!updated) return json({ error: 'not found' }, 404);

  publishDataUpdateToScope(scopeUuid, 'integrations');
  return json({ integration: updated });
});

const handleTest = requireAuth(async (_request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const { team, scopeUuid } = await getTeamContext(user);
  const integration = await getIntegrationById(id);
  if (!integration) return json({ error: 'not found' }, 404);
  if (integration.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);

  if (integration.provider === 'sms') {
    if (!teamSupportsSmsAlerting(team)) {
      return json({ ok: false, error: 'SMS alerting requires a Pro or Business plan' }, 403);
    }
    if (!integration.smsVerified || !integration.phoneNumber) {
      return json({ ok: false, error: 'SMS phone number must be verified before testing' }, 400);
    }
    const limit = getTeamSmsLimit(team);
    const claim = await claimSmsQuota(scopeUuid, limit, 1);
    if (!claim.ok) {
      return json({ ok: false, error: 'Monthly SMS limit reached' }, 403);
    }
    const smsResult = await sendSms({
      to: integration.phoneNumber,
      message: `Test SMS alert from Ayphr (${integration.name}).`,
      customRef: `test:${integration.id}`,
    });
    if (!smsResult.ok) {
      await refundSmsQuota(scopeUuid, 1, claim.periodKey);
      return json({ ok: false, error: smsResult.error, ...(smsResult.status !== undefined ? { status: smsResult.status } : {}) }, 400);
    }
    return json({ ok: true, status: smsResult.status });
  }

  if (!integration.webhookUrl) {
    return json({ ok: false, error: 'missing webhook url' }, 400);
  }

  const payload =
    integration.provider === 'slack'
      ? { text: `Test message from Ayphr integrations (${integration.name})` }
      : integration.provider === 'discord'
        ? { content: `Test message from Ayphr integrations (${integration.name})` }
        : { event: 'test', name: integration.name, message: 'Hello from Ayphr' };

  const result = await postToPinnedWebhook(integration.webhookUrl, JSON.stringify(payload), {
    timeoutMs: WEBHOOK_TIMEOUT_MS,
    headers: { 'Content-Type': 'application/json' },
  });

  if (result.ok) {
    return json({ ok: true, status: result.status });
  }
  if (result.status !== undefined) {
    return json({ ok: false, status: result.status });
  }
  return json({ ok: false, error: result.reason }, 400);
});

export {
  handleListMine as handleIntegrationsListMine,
  handleCreate as handleIntegrationCreate,
  handleGet as handleIntegrationGet,
  handleUpdate as handleIntegrationUpdate,
  handleDelete as handleIntegrationDelete,
  handleTest as handleIntegrationTest,
  handleSmsUsageGet,
  handleSmsSendCode,
  handleSmsVerifyCode,
};
