import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import type { AuthSession, PasskeySummary } from '@common';
import { api } from './api';

export function browserSupportsPasskeys(): boolean {
  return typeof window !== 'undefined' && browserSupportsWebAuthn();
}

export function shouldOfferPasskeyPrompt(hasPasskeys: boolean | undefined, supported: boolean): boolean {
  return hasPasskeys === false && supported;
}

export function getPasskeyErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'NotAllowedError') return 'Passkey prompt was cancelled.';
    if (error.name === 'SecurityError') return 'This site is not allowed to use passkeys.';
    if (error.message) return error.message;
  }
  return 'Could not use a passkey. Please try again.';
}

function passkeyError(error: unknown): Error {
  return new Error(getPasskeyErrorMessage(error));
}

export async function registerPasskey(password: string, name?: string): Promise<PasskeySummary> {
  try {
    const { challengeId, options } = await api.auth.passkeys.registrationOptions(password);
    const response = await startRegistration({
      optionsJSON: options as PublicKeyCredentialCreationOptionsJSON,
    });
    return await api.auth.passkeys.register({
      challengeId,
      response,
      ...(name ? { name } : {}),
    });
  } catch (error) {
    throw passkeyError(error);
  }
}

export async function signInWithPasskey(identifier?: string): Promise<AuthSession> {
  try {
    const trimmed = identifier?.trim();
    const { challengeId, options } = await api.auth.passkeys.authenticationOptions(trimmed || undefined);
    const response = await startAuthentication({
      optionsJSON: options as PublicKeyCredentialRequestOptionsJSON,
    });
    return await api.auth.passkeys.login({ challengeId, response });
  } catch (error) {
    throw passkeyError(error);
  }
}
