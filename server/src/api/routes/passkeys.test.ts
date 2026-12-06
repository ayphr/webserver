import { beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';

const startSession = mock(async () => 'token-1');
const notifyLogin = mock(async () => {});
const updateUser = mock(async () => {});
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
  requireAuth: (handler: unknown) => handler,
  startSession,
  getExpiryDate: (date: Date) => new Date(date.getTime() + 48 * 60 * 60 * 1000),
  getBearerToken: () => null,
}));
mock.module('./auth', () => ({
  deviceFingerprint: () => 'new-device',
}));
mock.module('../../lib/passkeyService', () => ({
  isPasskeyConfigured: () => true,
  buildAuthenticationOptions: mock(async () => ({ challengeId: 'challenge-1', options: {} })),
  buildRegistrationOptions: mock(async () => ({ challengeId: 'challenge-1', options: {} })),
  verifyAuthentication,
  verifyRegistration: mock(async () => ({ id: 'cred-1', name: 'Key' })),
  sanitizePasskeyName: (name: string) => name,
  toPasskeySummary: (credential: unknown) => credential,
  PasskeyError,
}));
mock.module('../../lib/db/passkeys', () => ({
  listPasskeysForUser: async () => [],
  renamePasskey: async () => true,
  deletePasskey: async () => true,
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

let handlers: typeof import('./passkeys');
beforeAll(async () => {
  handlers = await import('./passkeys');
});

beforeEach(() => {
  startSession.mockClear();
  notifyLogin.mockClear();
  updateUser.mockClear();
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
