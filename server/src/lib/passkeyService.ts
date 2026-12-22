import type {
  AuthenticationResponseJSON,
  AuthenticatorTransport,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import {
  MAX_PASSKEYS_PER_USER,
  PASSKEY_NAME_MAX_LENGTH,
  type PasskeyAuthenticationRequest,
  type PasskeyOptionsPayload,
  type PasskeyRegistrationRequest,
  type PasskeySummary,
  type User,
} from '@common';
import { WEBAUTHN_ORIGINS, WEBAUTHN_RP_ID, WEBAUTHN_RP_NAME } from '../env';
import {
  consumeWebAuthnChallenge,
  countPasskeysForUser,
  createPasskey,
  createWebAuthnChallenge,
  deletePasskey,
  findUserByLoginIdentifier,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  getPasskeyById,
  getUserFromUuid,
  isDuplicateKeyError,
  listPasskeysForUser,
  updatePasskeyAfterUse,
  verifyAuthenticationResponse,
  verifyPassword,
  verifyRegistrationResponse,
} from './passkeyServiceDependencies';
import type { PasskeyCredential } from './db/internal';

export const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60 * 1000;

export class PasskeyError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'PasskeyError';
  }
}

export function isPasskeyConfigured(): boolean {
  return Boolean(WEBAUTHN_RP_ID) && WEBAUTHN_ORIGINS.length > 0;
}

function assertConfigured(): void {
  if (!isPasskeyConfigured()) {
    throw new PasskeyError('passkeys are not configured', 503);
  }
}

export function sanitizePasskeyName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Passkey';
  const name = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, PASSKEY_NAME_MAX_LENGTH)
    .trim();
  return name || 'Passkey';
}

export function toPasskeySummary(credential: PasskeyCredential): PasskeySummary {
  return {
    id: credential.id,
    name: credential.name,
    createdAt: credential.createdAt,
    ...(credential.lastUsedAt ? { lastUsedAt: credential.lastUsedAt } : {}),
    deviceType: credential.deviceType,
    backedUp: credential.backedUp,
  };
}

function transportList(value: string[] | undefined): AuthenticatorTransport[] | undefined {
  return value as AuthenticatorTransport[] | undefined;
}

export async function buildRegistrationOptions(user: User, password: string): Promise<PasskeyOptionsPayload> {
  assertConfigured();
  if (!(await verifyPassword(password, user.auth.passwordHash))) {
    throw new PasskeyError('invalid password', 401);
  }
  const existing = await listPasskeysForUser(user.uuid);
  const options = await generateRegistrationOptions({
    rpName: WEBAUTHN_RP_NAME,
    rpID: WEBAUTHN_RP_ID,
    userName: user.username,
    userDisplayName: user.username,
    userID: new TextEncoder().encode(user.uuid),
    attestationType: 'none',
    excludeCredentials: existing.map((credential) => ({
      id: credential.id,
      transports: transportList(credential.transports),
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
  });
  const challengeId = crypto.randomUUID();
  const now = new Date();
  await createWebAuthnChallenge({
    id: challengeId,
    challenge: options.challenge,
    kind: 'registration',
    userUuid: user.uuid,
    createdAt: now,
    expiresAt: new Date(now.getTime() + WEBAUTHN_CHALLENGE_TTL_MS),
  });
  return { challengeId, options };
}

export async function verifyRegistration(user: User, body: PasskeyRegistrationRequest): Promise<PasskeySummary> {
  assertConfigured();
  const challenge = await consumeWebAuthnChallenge(body.challengeId, 'registration');
  if (!challenge || challenge.userUuid !== user.uuid) {
    throw new PasskeyError('registration challenge expired', 400);
  }

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body.response as RegistrationResponseJSON,
      expectedChallenge: challenge.challenge,
      expectedOrigin: WEBAUTHN_ORIGINS,
      expectedRPID: WEBAUTHN_RP_ID,
      requireUserVerification: false,
    });
  } catch {
    throw new PasskeyError('could not verify passkey', 400);
  }

  if (!verification.verified || !verification.registrationInfo) {
    throw new PasskeyError('could not verify passkey', 400);
  }

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  if (await getPasskeyById(credential.id)) {
    throw new PasskeyError('this passkey is already registered', 409);
  }
  if ((await countPasskeysForUser(user.uuid)) >= MAX_PASSKEYS_PER_USER) {
    throw new PasskeyError(`you can add up to ${MAX_PASSKEYS_PER_USER} passkeys`, 409);
  }

  const passkey: PasskeyCredential = {
    id: credential.id,
    userUuid: user.uuid,
    publicKey: Buffer.from(credential.publicKey).toString('base64url'),
    counter: credential.counter,
    transports: credential.transports,
    deviceType: credentialDeviceType,
    backedUp: credentialBackedUp,
    name: sanitizePasskeyName(body.name),
    createdAt: new Date(),
  };

  let created: boolean;
  try {
    created = await createPasskey(passkey);
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new PasskeyError('this passkey is already registered', 409);
    throw error;
  }
  if (!created) throw new PasskeyError(`you can add up to ${MAX_PASSKEYS_PER_USER} passkeys`, 409);

  return toPasskeySummary(passkey);
}

export async function buildAuthenticationOptions(identifier?: string): Promise<PasskeyOptionsPayload> {
  assertConfigured();
  const trimmed = identifier?.trim();
  const user = trimmed ? await findUserByLoginIdentifier(trimmed) : null;

  const options = await generateAuthenticationOptions({
    rpID: WEBAUTHN_RP_ID,
    userVerification: 'preferred',
  });
  const challengeId = crypto.randomUUID();
  const now = new Date();
  await createWebAuthnChallenge({
    id: challengeId,
    challenge: options.challenge,
    kind: 'authentication',
    ...(user ? { userUuid: user.uuid } : {}),
    createdAt: now,
    expiresAt: new Date(now.getTime() + WEBAUTHN_CHALLENGE_TTL_MS),
  });
  return { challengeId, options };
}

export async function verifyAuthentication(body: PasskeyAuthenticationRequest): Promise<User> {
  assertConfigured();
  const challenge = await consumeWebAuthnChallenge(body.challengeId, 'authentication');
  if (!challenge) throw new PasskeyError('authentication challenge expired', 400);

  const response = body.response as AuthenticationResponseJSON;
  const credential = await getPasskeyById(response.id);
  if (!credential) throw new PasskeyError('passkey not recognized', 400);
  if (challenge.userUuid && challenge.userUuid !== credential.userUuid) {
    throw new PasskeyError('passkey not recognized', 400);
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: WEBAUTHN_ORIGINS,
      expectedRPID: WEBAUTHN_RP_ID,
      credential: {
        id: credential.id,
        publicKey: new Uint8Array(Buffer.from(credential.publicKey, 'base64url')),
        counter: credential.counter,
        transports: transportList(credential.transports),
      },
    });
  } catch {
    throw new PasskeyError('could not verify passkey', 400);
  }

  if (!verification.verified) throw new PasskeyError('could not verify passkey', 400);

  await updatePasskeyAfterUse(credential.id, verification.authenticationInfo.newCounter, new Date());

  const user = await getUserFromUuid(credential.userUuid);
  if (!user) {
    await deletePasskey(credential.id, credential.userUuid);
    throw new PasskeyError('passkey not recognized', 400);
  }

  return user;
}

export async function buildReauthenticationOptions(user: User): Promise<PasskeyOptionsPayload> {
  assertConfigured();
  const existing = await listPasskeysForUser(user.uuid);
  if (existing.length === 0) {
    throw new PasskeyError('no passkeys registered on this account', 400);
  }

  const options = await generateAuthenticationOptions({
    rpID: WEBAUTHN_RP_ID,
    userVerification: 'required',
    allowCredentials: existing.map((credential) => ({
      id: credential.id,
      transports: transportList(credential.transports),
    })),
  });
  const challengeId = crypto.randomUUID();
  const now = new Date();
  await createWebAuthnChallenge({
    id: challengeId,
    challenge: options.challenge,
    kind: 'authentication',
    userUuid: user.uuid,
    createdAt: now,
    expiresAt: new Date(now.getTime() + WEBAUTHN_CHALLENGE_TTL_MS),
  });
  return { challengeId, options };
}

export async function verifyReauthentication(
  expectedUser: User,
  body: Pick<PasskeyAuthenticationRequest, 'challengeId' | 'response'>,
): Promise<void> {
  assertConfigured();
  const challenge = await consumeWebAuthnChallenge(body.challengeId, 'authentication');
  if (!challenge || challenge.userUuid !== expectedUser.uuid) {
    throw new PasskeyError('verification challenge expired', 400);
  }

  const response = body.response as AuthenticationResponseJSON;
  const credential = await getPasskeyById(response.id);
  if (!credential || credential.userUuid !== expectedUser.uuid) {
    throw new PasskeyError('passkey not recognized', 400);
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: WEBAUTHN_ORIGINS,
      expectedRPID: WEBAUTHN_RP_ID,
      requireUserVerification: true,
      credential: {
        id: credential.id,
        publicKey: new Uint8Array(Buffer.from(credential.publicKey, 'base64url')),
        counter: credential.counter,
        transports: transportList(credential.transports),
      },
    });
  } catch {
    throw new PasskeyError('could not verify passkey', 400);
  }

  if (!verification.verified) throw new PasskeyError('could not verify passkey', 400);

  await updatePasskeyAfterUse(credential.id, verification.authenticationInfo.newCounter, new Date());
}
