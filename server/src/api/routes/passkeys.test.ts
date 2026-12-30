import { beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';

const startSession = mock(async () => 'token-1');
const notifyLogin = mock(async () => {});
const updateUser = mock(async () => {});
const testUser = {
  uuid: 'user-1',
  username: 'alice',
  email: 'alice@example.com',
  emailVerifiedAt: new Date(),
  role: 'user' as const,
  auth: {},
  trustedDevices: ['known-device'],
  createdAt: new Date(),
  lastActive: new Date(),
};
const authGuardRegistrations: unknown[] = [];
const buildRegistrationOptions = mock(async () => ({ challengeId: 'challenge-1', options: {} }));
const listPasskeysForUser = mock(async () => []);
const renamePasskey = mock(async () => false);
const deletePasskey = mock(async () => false);
const activeSuspension = { id: 'suspension-1' };
const verifyAuthentication = mock(async () => ({
  uuid: 'user-1',
  username: 'alice',
  email: 'alice@example.com',
  emailVerifiedAt: new Date(),
  role: 'user',
  auth: {},
  trustedDevices: ['known-device'],
  createdAt: new Date(),
  lastActive: new Date(),
}));

class PasskeyError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'PasskeyError';
  }
}

mock.module('../auth', () => ({
  requireAuth: (
    handler: (request: Request, user: typeof testUser, params: { id?: string }) => Response | Promise<Response>,
    options: unknown,
  ) => {
    authGuardRegistrations.push(options);
    return async (request: Request, params: { id?: string } = {}) => handler(request, testUser, params);
  },
  startSession,
  attachSessionCookies: (_user: unknown, _request: Request, _token: string, response: Response) => response,
  getExpiryDate: (date: Date) => new Date(date.getTime() + 48 * 60 * 60 * 1000),
  getBearerToken: () => null,
}));
const resolveTrustedDeviceToken = mock(() => ({
  token: 'tok-new',
  fingerprint: 'new-device',
  isNewCookie: true,
}));
mock.module('./auth', () => ({
  resolveTrustedDeviceToken,
}));
mock.module('../../lib/passkeyService', () => ({
  isPasskeyConfigured: () => true,
  buildAuthenticationOptions: mock(async () => ({ challengeId: 'challenge-1', options: {} })),
  buildRegistrationOptions,
  verifyAuthentication,
  verifyRegistration: mock(async () => ({ id: 'cred-1', name: 'Key' })),
  sanitizePasskeyName: (name: string) => name,
  toPasskeySummary: (credential: unknown) => credential,
  PasskeyError,
}));
mock.module('../../lib/db/passkeys', () => ({
  listPasskeysForUser,
  renamePasskey,
  deletePasskey,
}));
mock.module('../../lib/db', () => ({
  getActiveSuspensionForUserUuid: async () => activeSuspension,
  updateUser,
}));
mock.module('../../lib/notifications', () => ({ notifyLogin }));
mock.module('../../lib/policies', () => ({ getPolicyStatus: async () => ({ upToDate: true }) }));
mock.module('../../lib/user', () => ({ toSelfUser: async (user: unknown) => user }));
mock.module('../../lib/rateLimit', () => ({
  createRateLimiter: () => ({
    check: async () => ({ allowed: true, retryAfterMs: 0 }),
  }),
  tooManyRequests: () => new Response(null, { status: 429 }),
}));
mock.module('../../lib/featureFlags', () => ({
  isFeatureFlagEnabled: async (key: string) => key !== 'service.suspended',
  serviceSuspendedResponse: () => new Response(JSON.stringify({ serviceSuspended: true }), { status: 503 }),
}));

let handlers: typeof import('./passkeys');
const routeModulePath = './passkeys?route-test';
beforeAll(async () => {
  handlers = (await import(routeModulePath)) as typeof import('./passkeys');
});

beforeEach(() => {
  startSession.mockClear();
  notifyLogin.mockClear();
  updateUser.mockClear();
  resolveTrustedDeviceToken.mockReset();
  resolveTrustedDeviceToken.mockImplementation(() => ({
    token: 'tok-new',
    fingerprint: 'new-device',
    isNewCookie: true,
  }));
  buildRegistrationOptions.mockClear();
  listPasskeysForUser.mockClear();
  renamePasskey.mockClear();
  deletePasskey.mockClear();
  verifyAuthentication.mockReset();
  verifyAuthentication.mockImplementation(async () => ({
    uuid: 'user-1',
    username: 'alice',
    email: 'alice@example.com',
    emailVerifiedAt: new Date(),
    role: 'user',
    auth: {},
    trustedDevices: ['known-device'],
    createdAt: new Date(),
    lastActive: new Date(),
  }));
});

describe('passkey management routes', () => {
  test('registers every management handler behind the authenticated guard', () => {
    expect(authGuardRegistrations).toHaveLength(5);
    expect(authGuardRegistrations).toEqual(Array(5).fill({
      allowSuspended: true,
      allowPolicyPending: true,
      allowEmailMissing: true,
    }));
  });

  test('builds registration options for the authenticated user', async () => {
    const response = await handlers.handlePasskeyRegistrationOptions(new Request('http://localhost/api/auth/passkeys/register/options', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'correct-password' }),
    }), {});

    expect(response.status).toBe(200);
    expect(buildRegistrationOptions).toHaveBeenCalledWith(testUser, 'correct-password');
  });

  test('lists only the authenticated user’s passkeys', async () => {
    const response = await handlers.handlePasskeysList(new Request('http://localhost/api/auth/passkeys'), {});

    expect(response.status).toBe(200);
    expect(listPasskeysForUser).toHaveBeenCalledWith('user-1');
  });

  test('renames only passkeys owned by the authenticated user', async () => {
    const response = await handlers.handlePasskeyRename(new Request('http://localhost/api/auth/passkeys/cred-2', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Work key' }),
    }), { id: 'cred-2' });

    expect(response.status).toBe(404);
    expect(renamePasskey).toHaveBeenCalledWith('cred-2', 'user-1', 'Work key');
  });

  test('deletes only passkeys owned by the authenticated user', async () => {
    const response = await handlers.handlePasskeyDelete(new Request('http://localhost/api/auth/passkeys/cred-2', {
      method: 'DELETE',
    }), { id: 'cred-2' });

    expect(response.status).toBe(404);
    expect(deletePasskey).toHaveBeenCalledWith('cred-2', 'user-1');
  });
});

describe('passkey login route', () => {
  test('notifies a new device while starting the session and includes suspension state', async () => {
    const request = new Request('http://localhost/api/auth/passkeys/login/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'test-agent' },
      body: JSON.stringify({ challengeId: 'challenge-1', response: { id: 'cred-1' } }),
    });

    const response = await handlers.handlePasskeyLoginVerify(request);
    expect(response.status).toBe(200);
    expect(startSession).toHaveBeenCalled();
    expect(notifyLogin).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      { sendEmail: true },
    );
    const body = await response.json() as Record<string, unknown>;
    expect(body.hasPasskeys).toBe(true);
    expect(body.suspension).toEqual(activeSuspension);
    expect(body).not.toHaveProperty('publicKey');
    expect(body).not.toHaveProperty('counter');
    expect(body).not.toHaveProperty('userUuid');
    expect(body).not.toHaveProperty('challenge');
  });

  test('does not email a fingerprint already trusted by the user', async () => {
    resolveTrustedDeviceToken.mockImplementationOnce(() => ({
      token: 'tok-known',
      fingerprint: 'new-device',
      isNewCookie: false,
    }));
    verifyAuthentication.mockImplementationOnce(async () => ({
      uuid: 'user-1',
      username: 'alice',
      email: 'alice@example.com',
      emailVerifiedAt: new Date(),
      role: 'user',
      auth: {},
      trustedDevices: ['new-device'],
      createdAt: new Date(),
      lastActive: new Date(),
    }));

    const response = await handlers.handlePasskeyLoginVerify(new Request('http://localhost/api/auth/passkeys/login/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ challengeId: 'challenge-1', response: { id: 'cred-1' } }),
    }));

    expect(response.status).toBe(200);
    expect(notifyLogin).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      { sendEmail: false },
    );
    expect(updateUser).not.toHaveBeenCalled();
  });

  test('returns 503 when passkeys are not configured', async () => {
    verifyAuthentication.mockRejectedValueOnce(new PasskeyError('passkeys are not configured', 503));

    const request = new Request('http://localhost/api/auth/passkeys/login/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ challengeId: 'challenge-1', response: { id: 'cred-1' } }),
    });

    const response = await handlers.handlePasskeyLoginVerify(request);
    expect(response.status).toBe(503);
    expect(startSession).not.toHaveBeenCalled();
  });
});
