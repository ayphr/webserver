import {
  getCollection,
  normalizeDateValues,
  trackMongoOperation,
  SMS_CODES_COLLECTION,
} from './internal';
import type { SmsCode } from './internal';

export async function createSmsCode(code: SmsCode): Promise<SmsCode> {
  const smsCodes = await getCollection('smsCodes');
  const normalized = normalizeDateValues(code);
  trackMongoOperation('insertOne', SMS_CODES_COLLECTION);
  await smsCodes.insertOne(normalized);
  return normalized;
}

export async function getLatestSmsCodeForIntegration(
  integrationId: string,
  teamId: string,
): Promise<SmsCode | null> {
  const smsCodes = await getCollection('smsCodes');
  trackMongoOperation('findOne', SMS_CODES_COLLECTION);
  return smsCodes.findOne(
    { integrationId, teamId },
    { projection: { _id: 0 }, sort: { createdAt: -1 } },
  );
}

export async function incrementSmsCodeAttempts(
  integrationId: string,
  teamId: string,
  codeHash: string,
): Promise<void> {
  const smsCodes = await getCollection('smsCodes');
  trackMongoOperation('updateOne', SMS_CODES_COLLECTION);
  await smsCodes.updateOne({ integrationId, teamId, codeHash }, { $inc: { attempts: 1 } });
}

export async function markSmsCodeUsed(
  integrationId: string,
  teamId: string,
  codeHash: string,
): Promise<boolean> {
  const smsCodes = await getCollection('smsCodes');
  trackMongoOperation('updateOne', SMS_CODES_COLLECTION);
  const result = await smsCodes.updateOne(
    { integrationId, teamId, codeHash, used: { $ne: true } },
    { $set: { used: true, usedAt: new Date() } },
  );
  return result.modifiedCount > 0;
}

export async function deleteSmsCodesForIntegration(
  integrationId: string,
  teamId: string,
): Promise<void> {
  const smsCodes = await getCollection('smsCodes');
  trackMongoOperation('deleteMany', SMS_CODES_COLLECTION);
  await smsCodes.deleteMany({ integrationId, teamId });
}
