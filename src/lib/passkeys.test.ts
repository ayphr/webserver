import { beforeAll, describe, expect, mock, test } from 'bun:test';

const registrationOptions = mock(async (_password: string) => ({
  challengeId: 'reg-challenge',
  options: { challenge: 'reg-challenge' },
}));
const register = mock(async () => ({ id: 'cred-1', name: 'Key' }));
const authenticationOptions = mock(async (identifier?: string) => ({
  challengeId: 'auth-challenge',
  options: { challenge: 'auth-challenge', identifier },
}));
const login = mock(async () => ({ user: { uuid: 'user-1' }, token: 'token-1', policyStatus: null }));

mock.module('./api', () => ({
  API_BASE_URL: 'http://localhost:7233',
  api: { auth: { passkeys: { registrationOptions, register, authenticationOptions, login } } },
}));

const startRegistration = mock(async () => ({ id: 'cred-1' }));
const startAuthentication = mock(async () => ({ id: 'cred-1' }));

mock.module('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => true,
  startRegistration,
  startAuthentication,
}));

let passkeys: typeof import('./passkeys');
beforeAll(async () => {
  passkeys = await import('./passkeys');
});

describe('passkey prompt policy', () => {
  test('offers the prompt only when the account has no passkeys and the browser supports them', () => {
    expect(passkeys.shouldOfferPasskeyPrompt(false, true)).toBe(true);
    expect(passkeys.shouldOfferPasskeyPrompt(true, true)).toBe(false);
    expect(passkeys.shouldOfferPasskeyPrompt(undefined, true)).toBe(false);
    expect(passkeys.shouldOfferPasskeyPrompt(false, false)).toBe(false);
  });
});

describe('getPasskeyErrorMessage', () => {
  test('maps cancellation and origin failures to friendly text', () => {
    const cancelled = new Error('cancelled');
    cancelled.name = 'NotAllowedError';
    const insecure = new Error('insecure');
    insecure.name = 'SecurityError';

    expect(passkeys.getPasskeyErrorMessage(cancelled)).toBe('Passkey prompt was cancelled.');
    expect(passkeys.getPasskeyErrorMessage(insecure)).toBe('This site is not allowed to use passkeys.');
  });

  test('falls back to the error message', () => {
    expect(passkeys.getPasskeyErrorMessage(new Error('Network down'))).toBe('Network down');
    expect(passkeys.getPasskeyErrorMessage(null)).toBe('Could not use a passkey. Please try again.');
  });
});

describe('registerPasskey', () => {
  test('passes the password to the options request and posts the browser response', async () => {
    await passkeys.registerPasskey('correct-password', 'My key');

    expect(registrationOptions).toHaveBeenCalledWith('correct-password');
    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: { challenge: 'reg-challenge' } });
    expect(register).toHaveBeenCalledWith({
      challengeId: 'reg-challenge',
      response: { id: 'cred-1' },
      name: 'My key',
    });
  });
});

describe('signInWithPasskey', () => {
  test('trims the identifier and passes it to the options request', async () => {
    await passkeys.signInWithPasskey('  alice  ');

    expect(authenticationOptions).toHaveBeenCalledWith('alice');
    expect(startAuthentication).toHaveBeenCalledWith({
      optionsJSON: { challenge: 'auth-challenge', identifier: 'alice' },
    });
    expect(login).toHaveBeenCalledWith({
      challengeId: 'auth-challenge',
      response: { id: 'cred-1' },
    });
  });

  test('omits empty identifiers for discoverable credentials', async () => {
    await passkeys.signInWithPasskey('   ');

    expect(authenticationOptions).toHaveBeenCalledWith(undefined);
  });
});
