import type { PublishedPolicyKey } from '@common';
import {
  POLICIES_COLLECTION,
  POLICY_REVISIONS_COLLECTION,
  getCollection,
  trackMongoOperation,
  type PolicyDocument,
  type PolicyRevisionDocument,
} from '../../lib/db/internal';

export type { PolicyDocument, PolicyRevisionDocument } from '../../lib/db/internal';

export async function getAllPolicies(): Promise<PolicyDocument[]> {
  const collection = await getCollection('policies');
  trackMongoOperation('find', POLICIES_COLLECTION);
  return collection.find({}, { projection: { _id: 0 } }).toArray();
}

export async function getPolicyByKey(key: PublishedPolicyKey): Promise<PolicyDocument | null> {
  const collection = await getCollection('policies');
  trackMongoOperation('findOne', POLICIES_COLLECTION);
  return collection.findOne({ key }, { projection: { _id: 0 } });
}

export async function upsertPolicy(doc: PolicyDocument): Promise<void> {
  const collection = await getCollection('policies');
  trackMongoOperation('updateOne', POLICIES_COLLECTION);
  await collection.updateOne(
    { key: doc.key },
    { $set: doc },
    { upsert: true },
  );
}

export async function insertPolicyRevision(doc: PolicyRevisionDocument): Promise<void> {
  const collection = await getCollection('policyRevisions');
  trackMongoOperation('insertOne', POLICY_REVISIONS_COLLECTION);
  await collection.insertOne(doc);
}
