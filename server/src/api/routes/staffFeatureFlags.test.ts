import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { BASE_POLICY_ID, getSeedFlagValues } from '@common';

const staffUser = {
  uuid: 'staff-1',
  username: 'alice',
  email: 'alice@ayphr.com',
  role: 'staff' as const,
  createdAt: new Date(),
  lastActive: new Date(),
  auth: {},
};

const verifyEmailCode = mock(async () => ({ status: 'verified' as const }));
const verifyReauthentication = mock(async () => ({}));
const setOverrideLayer = mock(async ({ layerId }: { layerId: string | null }) => ({
  basePolicy: { id: BASE_POLICY_ID, isBase: true, values: getSeedFlagValues(), version: 1 },
  policies: [],
  archivedPolicies: [],
  state: { overrideLayerId: layerId, stackVersion: 2 },
  loadedAt: Date.now(),
}));
const getFeatureFlagsSnapshot = mock(async () => ({
  basePolicy: { id: BASE_POLICY_ID, isBase: true, values: getSeedFlagValues(), version: 1 },
  policies: [],
  archivedPolicies: [],
  state: { overrideLayerId: null, stackVersion: 1 },
  loadedAt: Date.now(),
}));

mock.module('../auth', () => ({
  requireRole: (_role: string, handler: (req: Request, user: typeof staffUser, params: Record<string, string>) => Response | Promise<Response>) =>
    async (req: Request, params: Record<string, string> = {}) => handler(req, staffUser, params),
  requireAuth: (handler: (req: Request, user: typeof staffUser, params: Record<string, string>) => Response | Promise<Response>) =>
    async (req: Request, params: Record<string, string> = {}) => handler(req, staffUser, params),
}));
mock.module('../../lib/email', () => ({
  sendEmailCode: async () => ({ status: 'sent', expiresAt: new Date() }),
  verifyEmailCode,
}));
mock.module('../../lib/passkeyService', () => ({
  buildReauthenticationOptions: async () => ({ challengeId: 'c1', options: {} }),
  verifyReauthentication,
  PasskeyError: class extends Error { status = 401; },
}));
mock.module('../../lib/db/passkeys', () => ({
  countPasskeysForUser: async () => 1,
}));
mock.module('../../lib/db/teams', () => ({
  getTeamById: async () => null,
  getTeamForUser: async () => ({ id: 't-1', tier: 'pro', seats: 3, createdAt: new Date() }),
}));
mock.module('../../lib/db', () => ({
  getUserFromUuid: async () => null,
}));
mock.module('../../lib/rateLimit', () => ({
  createRateLimiter: () => ({ check: async () => ({ allowed: true, retryAfterMs: 0 }) }),
  tooManyRequests: () => new Response(null, { status: 429 }),
}));
mock.module('../../lib/featureFlags', () => ({
  FeatureFlagError: class extends Error { status = 400; },
  getFeatureFlagsSnapshot,
  setOverrideLayer,
  changesTouchStepUpFlag: (changes: Record<string, unknown>) => 'service.suspended' in changes,
  evaluateFlagsForContext: async () => ({
    flags: getSeedFlagValues(),
    sources: {},
    matchedPolicyIds: [],
    overrideActive: null,
    stackVersion: 1,
  }),
  buildTeamEvaluationContext: (t: unknown) => t,
  buildUserEvaluationContext: (u: unknown) => u,
  listFeatureFlagAudit: async () => ({ entries: [], total: 0, page: 1, limit: 25, totalPages: 1 }),
  updateBasePolicy: async () => getFeatureFlagsSnapshot(),
  createPolicy: async () => ({ policy: { id: 'p-1', name: 'Test', enabled: false }, snapshot: await getFeatureFlagsSnapshot() }),
  updatePolicy: async () => ({ policy: { id: 'p-1' }, snapshot: await getFeatureFlagsSnapshot() }),
  advancePolicyStage: async () => ({ policy: { id: 'p-1' }, snapshot: await getFeatureFlagsSnapshot() }),
  setPolicyArchived: async () => ({ policy: { id: 'p-1' }, snapshot: await getFeatureFlagsSnapshot() }),
  reorderPolicies: async () => getFeatureFlagsSnapshot(),
}));

const staffRoutes = await import('./staffFeatureFlags');

describe('staff feature flag routes', () => {
  beforeEach(() => {
    verifyEmailCode.mockClear();
    verifyReauthentication.mockClear();
    setOverrideLayer.mockClear();
  });

  test('override toggle rejects requests without step-up verification', async () => {
    const req = new Request('http://localhost/api/staff/flags/override', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ layerId: BASE_POLICY_ID }),
    });
    const res = await staffRoutes.handleStaffFlagsOverride(req, {});
    expect(res.status).toBe(403);
    expect(setOverrideLayer).not.toHaveBeenCalled();
  });

  test('override toggle succeeds with verified email code', async () => {
    const req = new Request('http://localhost/api/staff/flags/override', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ layerId: BASE_POLICY_ID, verificationMethod: 'email', code: '123456' }),
    });
    const res = await staffRoutes.handleStaffFlagsOverride(req, {});
    expect(res.status).toBe(200);
    expect(verifyEmailCode).toHaveBeenCalled();
    expect(setOverrideLayer).toHaveBeenCalled();
  });

  test('simulate evaluates synthetic profiles and returns sources', async () => {
    const req = new Request('http://localhost/api/staff/flags/simulate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        synthetic: { planTier: 'business', seatCount: 12, teamAgeDays: 90, availableCredits: 250 },
      }),
    });
    const res = await staffRoutes.handleStaffFlagsSimulate(req, {});
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body).toHaveProperty('flags');
    expect(body).toHaveProperty('sources');
    expect(body).toHaveProperty('matchedPolicyIds');
  });
});
