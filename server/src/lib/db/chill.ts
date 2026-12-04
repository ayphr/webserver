import { getCollection, trackMongoOperation, CHILL_OAUTH_GRANTS_COLLECTION, CHILL_SAVES_COLLECTION } from './internal';
import type { ChillOAuthGrantDocument, ChillSave, ChillSaveDocument } from './internal';

export async function createChillOAuthRequest(
  request: Omit<ChillOAuthGrantDocument, 'status' | 'userUuid' | 'codeHash' | 'accessTokenHash'>,
): Promise<void> {
  const grants = await getCollection('chillOAuthGrants');
  trackMongoOperation('insertOne', CHILL_OAUTH_GRANTS_COLLECTION);
  await grants.insertOne({ ...request, status: 'pending' });
}

export async function getPendingChillOAuthRequest(requestIdHash: string, now: Date) {
  const grants = await getCollection('chillOAuthGrants');
  trackMongoOperation('findOne', CHILL_OAUTH_GRANTS_COLLECTION);
  return grants.findOne({ requestIdHash, status: 'pending', expiresAt: { $gt: now } });
}

export async function approveChillOAuthRequest(
  requestIdHash: string,
  userUuid: string,
  codeHash: string,
  now: Date,
  expiresAt: Date,
): Promise<boolean> {
  const grants = await getCollection('chillOAuthGrants');
  trackMongoOperation('updateOne', CHILL_OAUTH_GRANTS_COLLECTION);
  const result = await grants.updateOne(
    { requestIdHash, status: 'pending', expiresAt: { $gt: now } },
    { $set: { status: 'approved', userUuid, codeHash, expiresAt } },
  );
  return result.modifiedCount === 1;
}

export async function denyChillOAuthRequest(requestIdHash: string, now: Date): Promise<boolean> {
  const grants = await getCollection('chillOAuthGrants');
  trackMongoOperation('updateOne', CHILL_OAUTH_GRANTS_COLLECTION);
  const result = await grants.updateOne(
    { requestIdHash, status: 'pending', expiresAt: { $gt: now } },
    { $set: { status: 'denied', expiresAt: now } },
  );
  return result.modifiedCount === 1;
}

export async function getApprovedChillOAuthCode(codeHash: string, now: Date) {
  const grants = await getCollection('chillOAuthGrants');
  trackMongoOperation('findOne', CHILL_OAUTH_GRANTS_COLLECTION);
  return grants.findOne({ codeHash, status: 'approved', expiresAt: { $gt: now } });
}

export async function activateChillOAuthGrant(
  codeHash: string,
  accessTokenHash: string,
  now: Date,
  expiresAt: Date,
): Promise<ChillOAuthGrantDocument | null> {
  const grants = await getCollection('chillOAuthGrants');
  trackMongoOperation('findOneAndUpdate', CHILL_OAUTH_GRANTS_COLLECTION);
  return grants.findOneAndUpdate(
    { codeHash, status: 'approved', expiresAt: { $gt: now } },
    { $set: { status: 'active', accessTokenHash, expiresAt } },
    { returnDocument: 'after' },
  );
}

export async function getActiveChillOAuthGrant(accessTokenHash: string, now: Date) {
  const grants = await getCollection('chillOAuthGrants');
  trackMongoOperation('findOne', CHILL_OAUTH_GRANTS_COLLECTION);
  return grants.findOne({ accessTokenHash, status: 'active', expiresAt: { $gt: now } });
}

export async function getChillSave(userUuid: string): Promise<ChillSaveDocument | null> {
  const saves = await getCollection('chillSaves');
  trackMongoOperation('findOne', CHILL_SAVES_COLLECTION);
  return saves.findOne({ userUuid });
}

export type ChillSaveWriteResult =
  | { status: 'saved'; document: ChillSaveDocument }
  | { status: 'conflict'; document: ChillSaveDocument | null };

export async function writeChillSave(
  userUuid: string,
  expectedRevision: number,
  save: ChillSave,
  updatedAt: Date,
): Promise<ChillSaveWriteResult> {
  const saves = await getCollection('chillSaves');
  trackMongoOperation('findOneAndUpdate', CHILL_SAVES_COLLECTION);
  try {
    const document = await saves.findOneAndUpdate(
      { userUuid, revision: expectedRevision },
      { $set: { save, updatedAt }, $inc: { revision: 1 } },
      { upsert: expectedRevision === 0, returnDocument: 'after' },
    );
    if (document) return { status: 'saved', document };
  } catch (error) {
    if (typeof error !== 'object' || error === null || (error as { code?: number }).code !== 11000) {
      throw error;
    }
  }

  trackMongoOperation('findOne', CHILL_SAVES_COLLECTION);
  return { status: 'conflict', document: await saves.findOne({ userUuid }) };
}
