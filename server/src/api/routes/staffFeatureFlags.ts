import {
  FEATURE_FLAG_DEFINITIONS,
  ROLLOUT_STRATEGY_METADATA,
  isRolloutStrategy,
  type AdvanceFeatureFlagPolicyRequest,
  type CreateFeatureFlagPolicyRequest,
  type FeatureFlagSimulationInput,
  type FeatureFlagSimulationResult,
  type FeatureFlagStepUpPayload,
  type FeatureFlagVerificationMethod,
  type ReorderFeatureFlagPoliciesRequest,
  type SetFeatureFlagOverrideRequest,
  type StaffFeatureFlagsPayload,
  type UpdateBaseFeatureFlagPolicyRequest,
  type UpdateFeatureFlagPolicyRequest,
  type User,
} from '@common';
import { json, readJsonBody } from '../../lib/http';
import { sendEmailCode, verifyEmailCode } from '../../lib/email';
import { countPasskeysForUser } from '../../lib/db/passkeys';
import { getTeamById } from '../../lib/db/teams';
import { getUserFromUuid } from '../../lib/db';
import { getClientIp } from '../../lib/requestContext';
import { createRateLimiter, tooManyRequests } from '../../lib/rateLimit';
import { createLogger } from '../../lib/logger';
import {
  buildReauthenticationOptions,
  PasskeyError,
  verifyReauthentication,
} from '../../lib/passkeyService';
import {
  advancePolicyStage,
  buildTeamEvaluationContext,
  buildUserEvaluationContext,
  changesTouchStepUpFlag,
  createPolicy,
  evaluateFlagsForContext,
  FeatureFlagError,
  getFeatureFlagsSnapshot,
  listFeatureFlagAudit,
  reorderPolicies,
  setOverrideLayer,
  setPolicyArchived,
  updateBasePolicy,
  updatePolicy,
  type FeatureFlagsSnapshot,
} from '../../lib/featureFlags';
import { requireRole } from '../auth';

const log = createLogger('staff-feature-flags');
const verifyEmailLimiter = createRateLimiter(15 * 60 * 1000, 10, 'staff-flags-email');
const verifyPasskeyLimiter = createRateLimiter(15 * 60 * 1000, 20, 'staff-flags-passkey');
const updateLimiter = createRateLimiter(15 * 60 * 1000, 60, 'staff-flags-update');

async function buildStaffPayload(
  userUuid: string,
  snapshot: FeatureFlagsSnapshot,
): Promise<StaffFeatureFlagsPayload> {
  const passkeyCount = await countPasskeysForUser(userUuid);
  return {
    basePolicy: snapshot.basePolicy,
    policies: snapshot.policies,
    archivedPolicies: snapshot.archivedPolicies,
    state: snapshot.state,
    registry: FEATURE_FLAG_DEFINITIONS,
    strategies: ROLLOUT_STRATEGY_METADATA,
    hasPasskeys: passkeyCount > 0,
  };
}

async function verifyStepUp(
  user: User,
  body: FeatureFlagStepUpPayload,
): Promise<{ ok: true; method: FeatureFlagVerificationMethod } | { ok: false; response: Response }> {
  if (body.verificationMethod === 'email') {
    if (!user.email) {
      return {
        ok: false,
        response: json({ error: 'A verified email address is required for email verification.' }, 400),
      };
    }
    if (typeof body.code !== 'string' || !body.code.trim()) {
      return { ok: false, response: json({ error: 'Verification code is required.' }, 400) };
    }
    const verified = await verifyEmailCode({
      email: user.email,
      purpose: 'staff_control',
      code: body.code.trim(),
      userUuid: user.uuid,
    });
    if (verified.status !== 'verified') {
      return { ok: false, response: json({ error: 'Invalid or expired verification code.' }, 401) };
    }
    return { ok: true, method: 'email' };
  }

  if (body.verificationMethod === 'passkey') {
    if (typeof body.challengeId !== 'string' || !body.challengeId || !body.response) {
      return { ok: false, response: json({ error: 'Passkey verification is required.' }, 400) };
    }
    try {
      await verifyReauthentication(user, {
        challengeId: body.challengeId,
        response: body.response,
      });
      return { ok: true, method: 'passkey' };
    } catch (error) {
      if (error instanceof PasskeyError) {
        return {
          ok: false,
          response: json({ error: error.message }, error.status === 503 ? 503 : 401),
        };
      }
      throw error;
    }
  }

  return {
    ok: false,
    response: json({ error: 'Step-up verification (email or passkey) is required for this change.' }, 403),
  };
}

function handleError(error: unknown): Response {
  if (error instanceof FeatureFlagError) {
    return json({ error: error.message }, error.status);
  }
  throw error;
}

export const handleStaffFlagsGet = requireRole('staff', async (_request, user) => {
  const snapshot = await getFeatureFlagsSnapshot({ bypassCache: true });
  return json(await buildStaffPayload(user.uuid, snapshot));
});

export const handleStaffFlagsSendEmailCode = requireRole('staff', async (request, user) => {
  if (!user.email) {
    return json({ error: 'A verified email address is required for email verification.' }, 400);
  }

  const check = await verifyEmailLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) return tooManyRequests(check.retryAfterMs);

  const result = await sendEmailCode({
    email: user.email,
    purpose: 'staff_control',
    userUuid: user.uuid,
  });
  switch (result.status) {
    case 'sent':
      return json({ sent: true, email: user.email, expiresAt: result.expiresAt.toISOString() });
    case 'rate_limited':
      return tooManyRequests(result.retryAfterMs);
    case 'not_configured':
      return json({ error: 'Email delivery is not configured, please try again later.' }, 503);
    case 'send_failed':
    default:
      return json({ error: 'Could not send verification code.' }, 502);
  }
});

export const handleStaffFlagsPasskeyOptions = requireRole('staff', async (request, user) => {
  const check = await verifyPasskeyLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) return tooManyRequests(check.retryAfterMs);

  try {
    return json(await buildReauthenticationOptions(user));
  } catch (error) {
    if (error instanceof PasskeyError) {
      return json({ error: error.message }, error.status);
    }
    throw error;
  }
});

export const handleStaffFlagsBaseUpdate = requireRole('staff', async (request, user) => {
  const check = await updateLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) return tooManyRequests(check.retryAfterMs);

  const body = await readJsonBody<UpdateBaseFeatureFlagPolicyRequest>(request);
  if (!body?.values || typeof body.values !== 'object') {
    return json({ error: 'values object is required.' }, 400);
  }

  let verificationMethod: FeatureFlagVerificationMethod | undefined;
  if (changesTouchStepUpFlag(body.values)) {
    const verified = await verifyStepUp(user, body);
    if (!verified.ok) return verified.response;
    verificationMethod = verified.method;
  }

  try {
    const snapshot = await updateBasePolicy({
      values: body.values,
      expectedVersion: body.expectedVersion,
      actor: { uuid: user.uuid, username: user.username },
      verificationMethod,
    });
    log.info({ updatedByUuid: user.uuid, verificationMethod }, 'base feature flag policy updated');
    return json(await buildStaffPayload(user.uuid, snapshot));
  } catch (error) {
    return handleError(error);
  }
});

export const handleStaffFlagsPolicyCreate = requireRole('staff', async (request, user) => {
  const check = await updateLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) return tooManyRequests(check.retryAfterMs);

  const body = await readJsonBody<CreateFeatureFlagPolicyRequest>(request);
  if (!body || typeof body.name !== 'string' || !body.changes || !isRolloutStrategy(body.strategy)) {
    return json({ error: 'name, changes, and valid strategy are required.' }, 400);
  }

  let verificationMethod: FeatureFlagVerificationMethod | undefined;
  if (body.enabled && changesTouchStepUpFlag(body.changes)) {
    const verified = await verifyStepUp(user, body);
    if (!verified.ok) return verified.response;
    verificationMethod = verified.method;
  }

  try {
    const { policy, snapshot } = await createPolicy({
      name: body.name,
      description: body.description,
      position: body.position,
      enabled: body.enabled,
      changes: body.changes,
      strategy: body.strategy,
      actor: { uuid: user.uuid, username: user.username },
      verificationMethod,
    });
    log.info({ policyId: policy.id, name: policy.name, enabled: policy.enabled, actor: user.username }, 'feature flag policy created');
    return json(await buildStaffPayload(user.uuid, snapshot), 201);
  } catch (error) {
    return handleError(error);
  }
});

export const handleStaffFlagsPolicyUpdate = requireRole('staff', async (request, user, params) => {
  const id = params.id;
  if (!id) return json({ error: 'Policy ID is required.' }, 400);

  const check = await updateLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) return tooManyRequests(check.retryAfterMs);

  const body = await readJsonBody<UpdateFeatureFlagPolicyRequest>(request);
  if (!body) return json({ error: 'Request body is required.' }, 400);
  if (body.strategy !== undefined && !isRolloutStrategy(body.strategy)) {
    return json({ error: 'Invalid rollout strategy.' }, 400);
  }

  const current = await getFeatureFlagsSnapshot();
  const existing = [...current.policies, ...current.archivedPolicies].find((p) => p.id === id);
  if (!existing) return json({ error: 'Policy not found.' }, 404);

  const touchesSensitive = changesTouchStepUpFlag(existing.changes)
    || (body.changes ? changesTouchStepUpFlag(body.changes) : false);
  const affectsLive = existing.enabled || Boolean(body.enabled);

  let verificationMethod: FeatureFlagVerificationMethod | undefined;
  if (touchesSensitive && affectsLive) {
    const verified = await verifyStepUp(user, body);
    if (!verified.ok) return verified.response;
    verificationMethod = verified.method;
  }

  try {
    const { snapshot } = await updatePolicy({
      id,
      name: body.name,
      description: body.description,
      position: body.position,
      enabled: body.enabled,
      changes: body.changes,
      strategy: body.strategy,
      expectedVersion: body.expectedVersion,
      actor: { uuid: user.uuid, username: user.username },
      verificationMethod,
    });
    log.info({ policyId: id, actor: user.username, verificationMethod }, 'feature flag policy updated');
    return json(await buildStaffPayload(user.uuid, snapshot));
  } catch (error) {
    return handleError(error);
  }
});

export const handleStaffFlagsPolicyAdvance = requireRole('staff', async (request, user, params) => {
  const id = params.id;
  if (!id) return json({ error: 'Policy ID is required.' }, 400);

  const body = await readJsonBody<AdvanceFeatureFlagPolicyRequest>(request);
  if (body?.direction !== 'forward' && body?.direction !== 'back') {
    return json({ error: 'direction must be forward or back.' }, 400);
  }

  try {
    const { snapshot } = await advancePolicyStage({
      id,
      direction: body.direction,
      actor: { uuid: user.uuid, username: user.username },
    });
    return json(await buildStaffPayload(user.uuid, snapshot));
  } catch (error) {
    return handleError(error);
  }
});

export const handleStaffFlagsPolicyArchive = requireRole('staff', async (request, user, params) => {
  const id = params.id;
  if (!id) return json({ error: 'Policy ID is required.' }, 400);

  const body = (await readJsonBody<FeatureFlagStepUpPayload>(request)) ?? {};
  const current = await getFeatureFlagsSnapshot();
  const existing = current.policies.find((p) => p.id === id);
  if (!existing) return json({ error: 'Policy not found.' }, 404);

  let verificationMethod: FeatureFlagVerificationMethod | undefined;
  if (existing.enabled && changesTouchStepUpFlag(existing.changes)) {
    const verified = await verifyStepUp(user, body);
    if (!verified.ok) return verified.response;
    verificationMethod = verified.method;
  }

  try {
    const { snapshot } = await setPolicyArchived({
      id,
      archived: true,
      actor: { uuid: user.uuid, username: user.username },
      verificationMethod,
    });
    return json(await buildStaffPayload(user.uuid, snapshot));
  } catch (error) {
    return handleError(error);
  }
});

export const handleStaffFlagsPolicyRestore = requireRole('staff', async (_request, user, params) => {
  const id = params.id;
  if (!id) return json({ error: 'Policy ID is required.' }, 400);

  try {
    const { snapshot } = await setPolicyArchived({
      id,
      archived: false,
      actor: { uuid: user.uuid, username: user.username },
    });
    return json(await buildStaffPayload(user.uuid, snapshot));
  } catch (error) {
    return handleError(error);
  }
});

export const handleStaffFlagsReorder = requireRole('staff', async (request, user) => {
  const check = await updateLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) return tooManyRequests(check.retryAfterMs);

  const body = await readJsonBody<ReorderFeatureFlagPoliciesRequest>(request);
  if (!body || !Array.isArray(body.orderedPolicyIds) || typeof body.expectedStackVersion !== 'number') {
    return json({ error: 'orderedPolicyIds array and expectedStackVersion number are required.' }, 400);
  }

  const current = await getFeatureFlagsSnapshot();
  const activeTouchesStepUp = current.policies.some((p) => p.enabled && changesTouchStepUpFlag(p.changes));

  let verificationMethod: FeatureFlagVerificationMethod | undefined;
  if (activeTouchesStepUp) {
    const verified = await verifyStepUp(user, body);
    if (!verified.ok) return verified.response;
    verificationMethod = verified.method;
  }

  try {
    const snapshot = await reorderPolicies({
      orderedPolicyIds: body.orderedPolicyIds,
      expectedStackVersion: body.expectedStackVersion,
      actor: { uuid: user.uuid, username: user.username },
      verificationMethod,
    });
    return json(await buildStaffPayload(user.uuid, snapshot));
  } catch (error) {
    return handleError(error);
  }
});

export const handleStaffFlagsOverride = requireRole('staff', async (request, user) => {
  const check = await updateLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) return tooManyRequests(check.retryAfterMs);

  const body = await readJsonBody<SetFeatureFlagOverrideRequest>(request);
  if (!body || (body.layerId !== null && typeof body.layerId !== 'string')) {
    return json({ error: 'layerId (string or null) is required.' }, 400);
  }

  const verified = await verifyStepUp(user, body);
  if (!verified.ok) return verified.response;

  try {
    const snapshot = await setOverrideLayer({
      layerId: body.layerId,
      actor: { uuid: user.uuid, username: user.username },
      verificationMethod: verified.method,
    });
    log.warn({ layerId: body.layerId, actor: user.username, verificationMethod: verified.method }, 'feature flag override updated');
    return json(await buildStaffPayload(user.uuid, snapshot));
  } catch (error) {
    return handleError(error);
  }
});

export const handleStaffFlagsSimulate = requireRole('staff', async (request) => {
  const body = (await readJsonBody<FeatureFlagSimulationInput>(request)) ?? {};
  const at = body.at ? new Date(body.at) : new Date();
  if (Number.isNaN(at.getTime())) {
    return json({ error: 'Invalid simulation timestamp.' }, 400);
  }

  let userContext = body.userUuid
    ? buildUserEvaluationContext(await getUserFromUuid(body.userUuid))
    : undefined;
  let teamContext = body.teamId
    ? buildTeamEvaluationContext(await getTeamById(body.teamId))
    : undefined;

  if (body.synthetic) {
    const syn = body.synthetic;
    if (syn.planTier || syn.seatCount !== undefined || syn.teamAgeDays !== undefined || syn.subscriptionStatus || syn.availableCredits !== undefined) {
      teamContext = {
        id: teamContext?.id ?? 'simulated-team',
        planTier: syn.planTier ?? teamContext?.planTier ?? 'free',
        seatCount: syn.seatCount ?? teamContext?.seatCount ?? 1,
        subscriptionStatus: syn.subscriptionStatus ?? teamContext?.subscriptionStatus ?? 'free',
        availableCredits: syn.availableCredits ?? teamContext?.availableCredits ?? 0,
        createdAt: syn.teamAgeDays !== undefined
          ? new Date(at.getTime() - syn.teamAgeDays * 24 * 60 * 60 * 1000)
          : teamContext?.createdAt,
      };
    }
    if (syn.userRole || syn.userAgeDays !== undefined) {
      userContext = {
        uuid: userContext?.uuid ?? 'simulated-user',
        role: syn.userRole ?? userContext?.role ?? 'user',
        createdAt: syn.userAgeDays !== undefined
          ? new Date(at.getTime() - syn.userAgeDays * 24 * 60 * 60 * 1000)
          : userContext?.createdAt,
      };
    }
  }

  const evaluated = await evaluateFlagsForContext({
    scope: 'full',
    user: userContext,
    team: teamContext,
    now: at,
  });

  const payload: FeatureFlagSimulationResult = {
    flags: evaluated.flags,
    sources: evaluated.sources,
    matchedPolicyIds: evaluated.matchedPolicyIds,
    overrideActive: evaluated.overrideActive,
    evaluatedAt: at.toISOString(),
  };
  return json(payload);
});

export const handleStaffFlagsAuditGet = requireRole('staff', async (request) => {
  const url = new URL(request.url);
  const page = Number(url.searchParams.get('page') ?? 1);
  const limit = Number(url.searchParams.get('limit') ?? 25);
  const policyId = url.searchParams.get('policyId') ?? undefined;
  return json(await listFeatureFlagAudit({
    page: Number.isFinite(page) ? page : 1,
    limit: Number.isFinite(limit) ? limit : 25,
    policyId,
  }));
});
