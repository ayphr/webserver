import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { createHash } from 'node:crypto';
import type { ChillOAuthGrantDocument, ChillSave, ChillSaveDocument } from '../../lib/db/internal';
import { hashChillOpaqueToken } from '../../lib/chillOAuth';

const REDIRECT_URI = 'https://chill-game.netlify.app/oauth/callback';
const CLIENT_URL = 'https://ayphr.com';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const user = { uuid: 'user-1', username: 'RainMaker' };

let grants: ChillOAuthGrantDocument[] = [];
let saveDocument: ChillSaveDocument | null = null;
let activeToken: string | null = null;

const findPending = mock(async (requestIdHash: string, now: Date) =>
  grants.find((grant) =>
    grant.requestIdHash === requestIdHash &&
    grant.status === 'pending' &&
    grant.expiresAt > now,
  ) ?? null);
const createRequest = mock(async (request: Omit<ChillOAuthGrantDocument, 'status' | 'userUuid' | 'codeHash' | 'accessTokenHash'>) => {
  grants.push({ ...request, status: 'pending' });
});
const approveRequest = mock(async (requestIdHash: string, userUuid: string, codeHash: string, now: Date, expiresAt: Date) => {
  const grant = grants.find((item) =>
    item.requestIdHash === requestIdHash &&
    item.status === 'pending' &&
    item.expiresAt > now,
  );
  if (!grant) return false;
  Object.assign(grant, { status: 'approved', userUuid, codeHash, expiresAt });
  return true;
});
const denyRequest = mock(async (requestIdHash: string, now: Date) => {
  const grant = grants.find((item) =>
    item.requestIdHash === requestIdHash &&
    item.status === 'pending' &&
    item.expiresAt > now,
  );
  if (!grant) return false;
  Object.assign(grant, { status: 'denied', expiresAt: now });
  return true;
});
const getApprovedCode = mock(async (codeHash: string, now: Date) =>
  grants.find((grant) =>
    grant.codeHash === codeHash &&
    grant.status === 'approved' &&
    grant.expiresAt > now,
  ) ?? null);
const activateGrant = mock(async (codeHash: string, accessTokenHash: string, now: Date, expiresAt: Date) => {
  const grant = grants.find((item) =>
    item.codeHash === codeHash &&
    item.status === 'approved' &&
    item.expiresAt > now,
  );
  if (!grant) return null;
  Object.assign(grant, { status: 'active', accessTokenHash, expiresAt });
  activeToken = accessTokenHash;
  return grant;
});
const getActiveGrant = mock(async (accessTokenHash: string, now: Date) =>
  grants.find((grant) =>
    grant.accessTokenHash === accessTokenHash &&
    grant.status === 'active' &&
    grant.expiresAt > now,
  ) ?? null);
const getSave = mock(async () => saveDocument);
const writeSave = mock(async (userUuid: string, expectedRevision: number, save: ChillSave, updatedAt: Date) => {
  if ((saveDocument?.revision ?? 0) !== expectedRevision) {
    return { status: 'conflict' as const, document: saveDocument };
  }
  saveDocument = { userUuid, revision: expectedRevision + 1, save, updatedAt };
  return { status: 'saved' as const, document: saveDocument };
});

mock.module('../auth', () => ({
  requireAuth: (handler: (...args: unknown[]) => unknown) =>
    async (request: Request, params: Record<string, string>) => handler(request, user, params),
  getBearerToken: (request: Request) => request.headers.get('authorization')?.replace(/^Bearer /i, '') ?? null,
  getAuthError: (message: string, status = 401) => Response.json({ error: message }, { status }),
}));
mock.module('../../env', () => ({
  CLIENT_URL,
  CHILL_OAUTH_REDIRECT_URI: REDIRECT_URI,
}));
mock.module('../../lib/rateLimit', () => ({
  createRateLimiter: () => ({ check: async () => ({ allowed: true, retryAfterMs: 0 }) }),
  tooManyRequests: () => Response.json({ error: 'rate limited' }, { status: 429 }),
}));
mock.module('../../lib/requestContext', () => ({ getClientIp: () => '127.0.0.1' }));
mock.module('../../lib/db', () => ({
  activateChillOAuthGrant: activateGrant,
  approveChillOAuthRequest: approveRequest,
  createChillOAuthRequest: createRequest,
  denyChillOAuthRequest: denyRequest,
  getActiveChillOAuthGrant: getActiveGrant,
  getApprovedChillOAuthCode: getApprovedCode,
  getPendingChillOAuthRequest: findPending,
  getChillSave: getSave,
  getUserFromUuid: async () => user,
  getActiveSuspensionForUserUuid: async () => null,
  writeChillSave: writeSave,
}));

const routeModulePath = './chill?chill-flow-test';

function authorizationUrl(state: string) {
  const url = new URL('http://localhost/api/oauth/authorize');
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: 'chill',
    redirect_uri: REDIRECT_URI,
    scope: 'chill.save.read chill.save.write',
    state,
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

function savePayload(): ChillSave {
  return {
    schemaVersion: 1,
    droplets: 25.75,
    runEarned: 20.25,
    lifetimeEarned: 100.5,
    upgrades: { gutters: 1, cisterns: 0, moonwells: 2 },
    moonseeds: 3,
    lastSimulatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('Chill OAuth and save routes', () => {
  beforeEach(() => {
    grants = [];
    saveDocument = null;
    activeToken = null;
    createRequest.mockClear();
    approveRequest.mockClear();
    denyRequest.mockClear();
    activateGrant.mockClear();
    getSave.mockClear();
    writeSave.mockClear();
  });

  test('redirects through Ayphr consent, issues a scoped token, and prevents code replay', async () => {
    const {
      handleChillAuthorization,
      handleChillConsent,
      handleChillToken,
    } = await import(routeModulePath) as typeof import('./chill');

    const state = 'state'.repeat(9);
    const start = await handleChillAuthorization(new Request(authorizationUrl(state)));
    expect(start.status).toBe(302);
    const consentUrl = new URL(start.headers.get('location')!);
    expect(consentUrl.origin).toBe(CLIENT_URL);
    expect(consentUrl.pathname).toBe('/oauth/chill');

    const requestId = consentUrl.searchParams.get('request_id')!;
    expect(grants[0]?.requestIdHash).toBe(hashChillOpaqueToken(requestId));
    expect(grants[0]?.requestIdHash).not.toBe(requestId);

    const details = await handleChillAuthorization(
      new Request(`http://localhost/api/oauth/authorize?request_id=${requestId}`, {
        headers: { authorization: 'Bearer ayphr-session-token' },
      }),
    );
    expect(details.status).toBe(200);
    expect(await details.json()).toEqual({
      client: 'Chill',
      scopes: ['chill.save.read', 'chill.save.write'],
      account: { username: 'RainMaker' },
    });

    const approval = await handleChillConsent(new Request('http://localhost/api/oauth/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ request_id: requestId, approve: true }),
    }), {});
    const callback = new URL((await approval.json() as { redirect_uri: string }).redirect_uri);
    expect(callback.origin).toBe('https://chill-game.netlify.app');
    expect(callback.searchParams.get('state')).toBe(state);
    const code = callback.searchParams.get('code')!;

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: 'chill',
      redirect_uri: REDIRECT_URI,
      code,
      code_verifier: VERIFIER,
    });
    const tokenRequest = () => new Request('http://localhost/api/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    const tokenResponse = await handleChillToken(tokenRequest());
    expect(tokenResponse.status).toBe(200);
    const token = await tokenResponse.json() as Record<string, unknown>;
    expect(token).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'chill.save.read chill.save.write',
    });
    expect(token.access_token).toBeString();
    expect(activeToken).toBe(hashChillOpaqueToken(token.access_token as string));
    expect(grants[0]?.codeHash).not.toBe(code);

    const replay = await handleChillToken(tokenRequest());
    expect(replay.status).toBe(400);
    expect(await replay.json()).toEqual({ error: 'invalid_grant' });
    expect(activateGrant).toHaveBeenCalledTimes(1);
  });

  test('returns only the authenticated account save and reports stale revisions', async () => {
    const { handleChillSaveGet, handleChillSavePut } = await import(routeModulePath) as typeof import('./chill');
    const token = 'game-access-token';
    grants.push({
      requestIdHash: 'request-hash',
      codeHash: 'code-hash',
      accessTokenHash: hashChillOpaqueToken(token),
      clientId: 'chill',
      redirectUri: REDIRECT_URI,
      state: 'x'.repeat(43),
      codeChallenge: CHALLENGE,
      scopes: ['chill.save.read', 'chill.save.write'],
      status: 'active',
      userUuid: user.uuid,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    const getRequest = () => new Request('http://localhost/api/games/chill/save', {
      headers: { authorization: `Bearer ${token}` },
    });
    const missing = await handleChillSaveGet(getRequest());
    expect(missing.status).toBe(404);

    const payload = savePayload();
    const putRequest = (expectedRevision: number, save: ChillSave) => new Request(
      'http://localhost/api/games/chill/save',
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ expectedRevision, save }),
      },
    );
    const created = await handleChillSavePut(putRequest(0, payload));
    expect(created.status).toBe(200);
    expect(await created.json()).toMatchObject({ save: payload, revision: 1 });

    const stale = await handleChillSavePut(putRequest(0, payload));
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ save: payload, revision: 1 });

    grants[0]!.scopes = ['chill.save.read'];
    const deniedWrite = await handleChillSavePut(putRequest(1, payload));
    expect(deniedWrite.status).toBe(403);
  });

  test('returns an access denied callback when the account owner declines', async () => {
    const { handleChillAuthorization, handleChillConsent } = await import(routeModulePath) as typeof import('./chill');
    const state = 'decline-state-'.repeat(3);
    const start = await handleChillAuthorization(new Request(authorizationUrl(state)));
    const requestId = new URL(start.headers.get('location')!).searchParams.get('request_id')!;
    const denied = await handleChillConsent(new Request('http://localhost/api/oauth/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ request_id: requestId, approve: false }),
    }), {});

    expect(denied.status).toBe(200);
    const callback = new URL((await denied.json() as { redirect_uri: string }).redirect_uri);
    expect(callback.searchParams.get('error')).toBe('access_denied');
    expect(callback.searchParams.get('state')).toBe(state);
    expect(denyRequest).toHaveBeenCalledTimes(1);
  });
});
