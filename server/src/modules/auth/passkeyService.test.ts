import { beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import type { User } from '@common';
import type { PasskeyCredential, WebAuthnChallenge } from '../../lib/db/internal';

const alice: User = {
  uuid: 'user-1',
  username: 'alice',
  email: 'alice@example.com',
  emailVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
  role: 'user',
  auth: { passwordHash: 'hash' },
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  lastActive: new Date('2026-01-01T00:00:00.000Z'),
};

const verifyPassword = mock(async (password: string) => password === 'correct-password');
const findUserByLoginIdentifier = mock(async (identifier: string) => identifier === 'alice' ? alice : null);
const listPasskeysForUser = mock(async () => [] as Array<{ id: string; transports?: string[] }>);
const countPasskeysForUser = mock(async () => 0);
const getPasskeyById = mock(async (): Promise<PasskeyCredential | null> => null);
const createPasskey = mock(async (_credential: PasskeyCredential): Promise<boolean> => true);
const updatePasskeyAfterUse = mock(async (_id: string, _counter: number, _lastUsedAt: Date) => {});
const createWebAuthnChallenge = mock(async (_challenge: WebAuthnChallenge) => {});
const consumeWebAuthnChallenge = mock(async (): Promise<WebAuthnChallenge | null> => null);
const getUserFromUuid = mock(async (): Promise<User | null> => alice);
const deletePasskey = mock(async (_id: string, _userUuid: string) => true);

const registrationInfo = {
  credential: {
    id: 'cred-1',
    publicKey: new Uint8Array([1, 2, 3]),
    counter: 0,
    transports: ['internal'],
  },
  credentialDeviceType: 'multiDevice',
  credentialBackedUp: true,
};

const generateAuthenticationOptions = mock(async (_options: Record<string, unknown>) => ({ challenge: 'auth-challenge' }));
const verifyRegistrationResponse = mock(async () => ({ verified: true, registrationInfo }));

mock.module('./passkeyServiceDependencies', () => ({
  verifyPassword,
  isDuplicateKeyError: (error: unknown) =>
    typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000,
  findUserByLoginIdentifier,
  getUserFromUuid,
  listPasskeysForUser,
  countPasskeysForUser,
  getPasskeyById,
  createPasskey,
  updatePasskeyAfterUse,
  createWebAuthnChallenge,
  consumeWebAuthnChallenge,
  deletePasskey,
  generateRegistrationOptions: mock(async () => ({ challenge: 'reg-challenge', rp: { id: 'localhost' } })),
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse: mock(async () => ({
    verified: true,
    authenticationInfo: { newCounter: 7 },
  })),
}));

let service: typeof import('./passkeyService');
beforeAll(async () => {
  service = await import('./passkeyService');
});

beforeEach(() => {
  countPasskeysForUser.mockImplementation(async () => 0);
  createPasskey.mockImplementation(async () => true);
  verifyRegistrationResponse.mockImplementation(async () => ({ verified: true, registrationInfo }));
  verifyPassword.mockClear();
  findUserByLoginIdentifier.mockClear();
  listPasskeysForUser.mockClear();
  countPasskeysForUser.mockClear();
  getPasskeyById.mockClear();
  createPasskey.mockClear();
  updatePasskeyAfterUse.mockClear();
  createWebAuthnChallenge.mockClear();
  consumeWebAuthnChallenge.mockClear();
  getUserFromUuid.mockClear();
  deletePasskey.mockClear();
  generateAuthenticationOptions.mockClear();
});

describe('sanitizePasskeyName', () => {
  test('trims, collapses whitespace, and strips control characters', () => {
    expect(service.sanitizePasskeyName('  My \n  key  ')).toBe('My key');
  });

  test('caps the name and falls back for empty input', () => {
    expect(service.sanitizePasskeyName('x'.repeat(60))).toHaveLength(50);
    expect(service.sanitizePasskeyName('')).toBe('Passkey');
    expect(service.sanitizePasskeyName(undefined)).toBe('Passkey');
  });
});

describe('buildRegistrationOptions', () => {
  test('rejects a wrong password', async () => {
    await expect(service.buildRegistrationOptions(alice, 'wrong'))
      .rejects.toMatchObject({ status: 401 });
  });

  test('excludes existing credentials and stores a registration challenge', async () => {
    listPasskeysForUser.mockResolvedValueOnce([{ id: 'old-cred', transports: ['internal'] }]);

    const result = await service.buildRegistrationOptions(alice, 'correct-password');

    expect(result).toEqual({ challengeId: expect.any(String), options: { challenge: 'reg-challenge', rp: { id: 'localhost' } } });
    expect(createWebAuthnChallenge).toHaveBeenCalledWith(expect.objectContaining({
      challenge: 'reg-challenge',
      kind: 'registration',
      userUuid: 'user-1',
    }));
  });
});

describe('verifyRegistration', () => {
  test('rejects a challenge owned by another user', async () => {
    consumeWebAuthnChallenge.mockResolvedValueOnce({
      id: 'challenge-1',
      challenge: 'reg-challenge',
      kind: 'registration',
      userUuid: 'someone-else',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(service.verifyRegistration(alice, { challengeId: 'challenge-1', response: {} }))
      .rejects.toMatchObject({ status: 400 });
  });

  test('rejects a user at the passkey cap', async () => {
    consumeWebAuthnChallenge.mockResolvedValueOnce({
      id: 'challenge-1',
      challenge: 'reg-challenge',
      kind: 'registration',
      userUuid: 'user-1',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    countPasskeysForUser.mockResolvedValueOnce(10);

    await expect(service.verifyRegistration(alice, { challengeId: 'challenge-1', response: {} }))
      .rejects.toMatchObject({ status: 409 });
  });

  test('accepts only one concurrent registration when one slot remains', async () => {
    const registrationChallenge = (id: string): WebAuthnChallenge => ({
      id,
      challenge: 'reg-challenge',
      kind: 'registration',
      userUuid: 'user-1',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    let storedCount = 9;
    countPasskeysForUser.mockResolvedValue(9);
    createPasskey.mockImplementation(async () => {
      if (storedCount >= 10) return false;
      storedCount += 1;
      return true;
    });
    consumeWebAuthnChallenge
      .mockResolvedValueOnce(registrationChallenge('challenge-1'))
      .mockResolvedValueOnce(registrationChallenge('challenge-2'));
    verifyRegistrationResponse
      .mockResolvedValueOnce({
        verified: true,
        registrationInfo: { ...registrationInfo, credential: { ...registrationInfo.credential, id: 'cred-10' } },
      })
      .mockResolvedValueOnce({
        verified: true,
        registrationInfo: { ...registrationInfo, credential: { ...registrationInfo.credential, id: 'cred-11' } },
      });

    const results = await Promise.allSettled([
      service.verifyRegistration(alice, { challengeId: 'challenge-1', response: {} }),
      service.verifyRegistration(alice, { challengeId: 'challenge-2', response: {} }),
    ]);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(rejected?.reason).toMatchObject({ status: 409 });
    expect(storedCount).toBe(10);
    expect(createPasskey).toHaveBeenCalledTimes(2);
  });

  test('rejects a credential id that is already registered', async () => {
    consumeWebAuthnChallenge.mockResolvedValueOnce({
      id: 'challenge-1',
      challenge: 'reg-challenge',
      kind: 'registration',
      userUuid: 'user-1',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    getPasskeyById.mockResolvedValueOnce({
      id: 'cred-1',
      userUuid: 'someone-else',
      publicKey: Buffer.from([1]).toString('base64url'),
      counter: 0,
      deviceType: 'multiDevice',
      backedUp: true,
      name: 'Key',
      createdAt: new Date(),
    });

    await expect(service.verifyRegistration(alice, { challengeId: 'challenge-1', response: {} }))
      .rejects.toMatchObject({ status: 409 });
  });

  test('stores the base64url public key and returns a summary without secrets', async () => {
    consumeWebAuthnChallenge.mockResolvedValueOnce({
      id: 'challenge-1',
      challenge: 'reg-challenge',
      kind: 'registration',
      userUuid: 'user-1',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    const summary = await service.verifyRegistration(alice, {
      challengeId: 'challenge-1',
      response: {},
      name: '  My key  ',
    });

    expect(createPasskey).toHaveBeenCalledWith(expect.objectContaining({
      id: 'cred-1',
      userUuid: 'user-1',
      publicKey: Buffer.from([1, 2, 3]).toString('base64url'),
      counter: 0,
      name: 'My key',
      deviceType: 'multiDevice',
      backedUp: true,
    }));
    expect(summary).toMatchObject({
      id: 'cred-1',
      name: 'My key',
      deviceType: 'multiDevice',
      backedUp: true,
    });
    expect(summary).not.toHaveProperty('publicKey');
    expect(summary).not.toHaveProperty('userUuid');
  });
});

describe('buildAuthenticationOptions', () => {
  test('keeps known identifier options discoverable and binds the challenge to the user', async () => {
    const result = await service.buildAuthenticationOptions('alice');

    expect(generateAuthenticationOptions).toHaveBeenCalledWith(expect.not.objectContaining({
      allowCredentials: expect.anything(),
    }));
    expect(listPasskeysForUser).not.toHaveBeenCalled();
    expect(createWebAuthnChallenge).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'authentication',
      userUuid: 'user-1',
    }));
    expect(result.options).not.toHaveProperty('allowCredentials');
  });

  test('returns discoverable options for an unknown identifier without a user binding', async () => {
    findUserByLoginIdentifier.mockResolvedValueOnce(null);
    const discoverableResult = await service.buildAuthenticationOptions();
    const discoverableOptions = generateAuthenticationOptions.mock.calls[0]?.[0];

    generateAuthenticationOptions.mockClear();
    createWebAuthnChallenge.mockClear();
    const unknownResult = await service.buildAuthenticationOptions('nobody');

    expect(unknownResult.options).toEqual(discoverableResult.options);
    expect(generateAuthenticationOptions).toHaveBeenCalledWith(discoverableOptions);
    expect(generateAuthenticationOptions.mock.calls[0]?.[0]).not.toHaveProperty('allowCredentials');
    expect(createWebAuthnChallenge).toHaveBeenCalledWith(expect.not.objectContaining({ userUuid: expect.anything() }));
    expect(listPasskeysForUser).not.toHaveBeenCalled();
  });
});

describe('verifyAuthentication', () => {
  const challenge = {
    id: 'challenge-1',
    challenge: 'auth-challenge',
    kind: 'authentication' as const,
    userUuid: 'user-1',
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  };

  test('rejects a credential owned by another user when the challenge is scoped', async () => {
    consumeWebAuthnChallenge.mockResolvedValueOnce(challenge);
    getPasskeyById.mockResolvedValueOnce({
      id: 'cred-1',
      userUuid: 'someone-else',
      publicKey: Buffer.from([1]).toString('base64url'),
      counter: 0,
      deviceType: 'multiDevice',
      backedUp: true,
      name: 'Key',
      createdAt: new Date(),
    });

    await expect(service.verifyAuthentication({ challengeId: 'challenge-1', response: { id: 'cred-1' } }))
      .rejects.toMatchObject({ status: 400 });
  });

  test('updates the counter and returns the credential owner', async () => {
    consumeWebAuthnChallenge.mockResolvedValueOnce(challenge);
    getPasskeyById.mockResolvedValueOnce({
      id: 'cred-1',
      userUuid: 'user-1',
      publicKey: Buffer.from([1]).toString('base64url'),
      counter: 0,
      deviceType: 'multiDevice',
      backedUp: true,
      name: 'Key',
      createdAt: new Date(),
    });

    const user = await service.verifyAuthentication({
      challengeId: 'challenge-1',
      response: { id: 'cred-1' },
    });

    expect(user).toBe(alice);
    expect(updatePasskeyAfterUse).toHaveBeenCalledWith('cred-1', 7, expect.any(Date));
  });

  test('deletes an orphaned credential and rejects', async () => {
    consumeWebAuthnChallenge.mockResolvedValueOnce(challenge);
    getPasskeyById.mockResolvedValueOnce({
      id: 'cred-1',
      userUuid: 'user-1',
      publicKey: Buffer.from([1]).toString('base64url'),
      counter: 0,
      deviceType: 'multiDevice',
      backedUp: true,
      name: 'Key',
      createdAt: new Date(),
    });
    getUserFromUuid.mockResolvedValueOnce(null);

    await expect(service.verifyAuthentication({ challengeId: 'challenge-1', response: { id: 'cred-1' } }))
      .rejects.toMatchObject({ status: 400 });
    expect(deletePasskey).toHaveBeenCalledWith('cred-1', 'user-1');
  });
});
