import { trackMongoOperation, DOMAIN_VERIFICATIONS_COLLECTION, getCollection, normalizeDateValues } from '../../lib/db/internal';
import { registerUserCleanup } from '../../platform/db';

import type { DomainVerification } from '../../lib/db/internal';

const COLLECTION = DOMAIN_VERIFICATIONS_COLLECTION;

export async function createDomainVerification(verification: DomainVerification) {
  const domainVerifications = await getCollection('domainVerifications');
  const normalized = normalizeDateValues(verification);
  trackMongoOperation('insertOne', COLLECTION);
  await domainVerifications.insertOne(normalized);
  return normalized;
}

export async function getLatestDomainVerification(userUuid: string, socialType: string, domain: string) {
  const domainVerifications = await getCollection('domainVerifications');
  trackMongoOperation('find', COLLECTION);
  return domainVerifications
    .find({ userUuid, socialType, domain })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
}

export async function markDomainVerificationVerified(id: string) {
  const domainVerifications = await getCollection('domainVerifications');
  trackMongoOperation('updateOne', COLLECTION);
  await domainVerifications.updateOne({ id }, { $set: { verifiedAt: new Date() } });
}

export async function deleteDomainVerificationsForUser(userUuid: string) {
  const domainVerifications = await getCollection('domainVerifications');
  trackMongoOperation('deleteMany', COLLECTION);
  await domainVerifications.deleteMany({ userUuid });
}

export async function deleteDomainVerifications(userUuid: string, socialType: string, domain?: string) {
  const domainVerifications = await getCollection('domainVerifications');
  const filter: Record<string, unknown> = { userUuid, socialType };
  if (domain) filter.domain = domain;
  trackMongoOperation('deleteMany', COLLECTION);
  await domainVerifications.deleteMany(filter);
}

registerUserCleanup('domainVerifications', deleteDomainVerificationsForUser);
