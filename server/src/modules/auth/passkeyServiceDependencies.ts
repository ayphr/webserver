export {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
export { verifyPassword } from '../../api/auth';
export { findUserByLoginIdentifier } from './identityService';
export { getUserFromUuid } from '../users/repository';
export { isDuplicateKeyError } from '../../lib/http';
export {
  countPasskeysForUser,
  createPasskey,
  createWebAuthnChallenge,
  deletePasskey,
  getPasskeyById,
  listPasskeysForUser,
  updatePasskeyAfterUse,
  consumeWebAuthnChallenge,
} from './passkeysRepository';
