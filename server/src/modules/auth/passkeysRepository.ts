import { MAX_PASSKEYS_PER_USER } from '@common';
import type { Collection } from 'mongodb';
import { isDuplicateKeyError } from '../../lib/http';
import { registerUserCleanup } from '../../platform/db';
import {
  getCollection,
  normalizeDateValues,
  trackMongoOperation,
  PASSKEYS_COLLECTION,
  WEBAUTHN_CHALLENGES_COLLECTION,
} from '../../lib/db/internal';
import type { PasskeyCredential, WebAuthnChallenge, WebAuthnChallengeKind } from '../../lib/db/internal';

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

async function assignLegacyPasskeySlots(
  passkeys: Collection<PasskeyCredential>,
  userUuid: string,
): Promise<void> {
  trackMongoOperation('countDocuments', PASSKEYS_COLLECTION);
  const unassignedCount = await passkeys.countDocuments({ userUuid, slot: { $exists: false } });
  if (unassignedCount === 0) return;

  for (let slot = 0; slot < MAX_PASSKEYS_PER_USER; slot += 1) {
    try {
      trackMongoOperation('findOneAndUpdate', PASSKEYS_COLLECTION);
      const assigned = await passkeys.findOneAndUpdate(
        { userUuid, slot: { $exists: false } },
        { $set: { slot } },
        { returnDocument: 'after' },
      );
      if (!assigned) return;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }
}

export async function createPasskey(credential: PasskeyCredential): Promise<boolean> {
  const passkeys = await getCollection('passkeys');
  trackMongoOperation('countDocuments', PASSKEYS_COLLECTION);
  if ((await passkeys.countDocuments({ userUuid: credential.userUuid })) >= MAX_PASSKEYS_PER_USER) {
    return false;
  }

  await assignLegacyPasskeySlots(passkeys, credential.userUuid);

  trackMongoOperation('countDocuments', PASSKEYS_COLLECTION);
  if ((await passkeys.countDocuments({ userUuid: credential.userUuid })) >= MAX_PASSKEYS_PER_USER) {
    return false;
  }

  for (let slot = 0; slot < MAX_PASSKEYS_PER_USER; slot += 1) {
    try {
      trackMongoOperation('insertOne', PASSKEYS_COLLECTION);
      await passkeys.insertOne(normalizeDateValues({ ...credential, slot }));
      return true;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;

      trackMongoOperation('findOne', PASSKEYS_COLLECTION);
      const existing = await passkeys.findOne({ id: credential.id }, { projection: { _id: 0 } });
      if (existing) throw error;

      trackMongoOperation('countDocuments', PASSKEYS_COLLECTION);
      if ((await passkeys.countDocuments({ userUuid: credential.userUuid })) >= MAX_PASSKEYS_PER_USER) {
        return false;
      }
    }
  }

  return false;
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

registerUserCleanup('passkeys', deletePasskeysForUser);
