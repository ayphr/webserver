import {
  getCollection,
  trackMongoOperation,
  SAVED_QUERIES_COLLECTION,
  normalizeDateValues,
} from './internal';
import type { SavedQueryRecord } from '@common';

export async function createSavedQuery(record: SavedQueryRecord): Promise<SavedQueryRecord> {
  const savedQueries = await getCollection('savedQueries');
  const normalized = normalizeDateValues(record);
  trackMongoOperation('insertOne', SAVED_QUERIES_COLLECTION);
  await savedQueries.insertOne(normalized);
  return normalized;
}

export async function getSavedQueryById(id: string): Promise<SavedQueryRecord | null> {
  const savedQueries = await getCollection('savedQueries');
  trackMongoOperation('findOne', SAVED_QUERIES_COLLECTION);
  return savedQueries.findOne({ id });
}

export async function getSavedQueriesForTeamId(
  teamId: string,
  limit = 50,
): Promise<SavedQueryRecord[]> {
  const savedQueries = await getCollection('savedQueries');
  trackMongoOperation('find', SAVED_QUERIES_COLLECTION);
  return savedQueries
    .find({ teamId })
    .sort({ savedAt: -1 })
    .limit(Math.max(1, Math.min(limit, 100)))
    .toArray();
}

export async function countSavedQueriesForTeamId(teamId: string): Promise<number> {
  const savedQueries = await getCollection('savedQueries');
  trackMongoOperation('countDocuments', SAVED_QUERIES_COLLECTION);
  return savedQueries.countDocuments({ teamId });
}

export async function deleteSavedQuery(id: string, teamId: string): Promise<boolean> {
  const savedQueries = await getCollection('savedQueries');
  trackMongoOperation('deleteOne', SAVED_QUERIES_COLLECTION);
  const result = await savedQueries.deleteOne({ id, teamId });
  return result.deletedCount > 0;
}
