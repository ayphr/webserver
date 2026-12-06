export {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
export { verifyPassword } from '../api/auth';
export { findUserByLoginIdentifier } from './authIdentityService';
export { getUserFromUuid } from './db';
export { isDuplicateKeyError } from './http';
export {
  countPasskeysForUser,
  createPasskey,
  createWebAuthnChallenge,
  deletePasskey,
  getPasskeyById,
  listPasskeysForUser,
  updatePasskeyAfterUse,
  consumeWebAuthnChallenge,
} from './db/passkeys';
