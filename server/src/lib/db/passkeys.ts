import {
  getCollection,
  normalizeDateValues,
  trackMongoOperation,
  PASSKEYS_COLLECTION,
  WEBAUTHN_CHALLENGES_COLLECTION,
} from './internal';
import type { PasskeyCredential, WebAuthnChallenge, WebAuthnChallengeKind } from './internal';

export async function countPasskeysForUser(userUuid: string): Promise<number> {
  const passkeys = await getCollection('passkeys');
  trackMongoOperation('countDocuments', PASSKEYS_COLLECTION);
  return passkeys.countDocuments({ userUuid });
}

export async function listPasskeysForUser(userUuid: string): Promise<PasskeyCredential[]> {
  const passkeys = await getCollection('passkeys');
  trackMongoOperation('find', PASSKEYS_COLLECTION);
  return passkeys
    .find({ userUuid }, { projection: { _id: 0 } })
    .sort({ createdAt: 1 })
    .toArray();
}

export async function getPasskeyById(id: string): Promise<PasskeyCredential | null> {
  const passkeys = await getCollection('passkeys');
  trackMongoOperation('findOne', PASSKEYS_COLLECTION);
  return passkeys.findOne({ id }, { projection: { _id: 0 } });
}

export async function createPasskey(credential: PasskeyCredential): Promise<void> {
  const passkeys = await getCollection('passkeys');
  trackMongoOperation('insertOne', PASSKEYS_COLLECTION);
  await passkeys.insertOne(normalizeDateValues(credential));
}

export async function updatePasskeyAfterUse(id: string, counter: number, lastUsedAt: Date): Promise<void> {
  const passkeys = await getCollection('passkeys');
  trackMongoOperation('updateOne', PASSKEYS_COLLECTION);
  await passkeys.updateOne({ id }, { $set: { counter, lastUsedAt } });
}

export async function renamePasskey(id: string, userUuid: string, name: string): Promise<boolean> {
  const passkeys = await getCollection('passkeys');
  trackMongoOperation('updateOne', PASSKEYS_COLLECTION);
  const result = await passkeys.updateOne({ id, userUuid }, { $set: { name } });
  return result.matchedCount > 0;
}

export async function deletePasskey(id: string, userUuid: string): Promise<boolean> {
  const passkeys = await getCollection('passkeys');
  trackMongoOperation('deleteOne', PASSKEYS_COLLECTION);
  const result = await passkeys.deleteOne({ id, userUuid });
  return result.deletedCount > 0;
}

export async function deletePasskeysForUser(userUuid: string): Promise<void> {
  const passkeys = await getCollection('passkeys');
  trackMongoOperation('deleteMany', PASSKEYS_COLLECTION);
  await passkeys.deleteMany({ userUuid });
}

export async function deleteWebAuthnChallengesForUser(userUuid: string): Promise<void> {
  const challenges = await getCollection('webauthnChallenges');
  trackMongoOperation('deleteMany', WEBAUTHN_CHALLENGES_COLLECTION);
  await challenges.deleteMany({ userUuid });
}

export async function createWebAuthnChallenge(challenge: WebAuthnChallenge): Promise<void> {
  const challenges = await getCollection('webauthnChallenges');
  trackMongoOperation('insertOne', WEBAUTHN_CHALLENGES_COLLECTION);
  await challenges.insertOne(normalizeDateValues(challenge));
}

export async function consumeWebAuthnChallenge(
  id: string,
  kind: WebAuthnChallengeKind,
): Promise<WebAuthnChallenge | null> {
  const challenges = await getCollection('webauthnChallenges');
  trackMongoOperation('findOneAndDelete', WEBAUTHN_CHALLENGES_COLLECTION);
  const result = await challenges.findOneAndDelete({
    id,
    kind,
    expiresAt: { $gt: new Date() },
  });
  return (result as WebAuthnChallenge | null) ?? null;
}
