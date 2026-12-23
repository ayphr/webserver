import {
  getCollection,
  trackMongoOperation,
  SAVED_FORECASTS_COLLECTION,
  normalizeDateValues,
} from './internal';
import type { SavedForecastRecord } from '@common';

export async function createSavedForecast(record: SavedForecastRecord): Promise<SavedForecastRecord> {
  const forecasts = await getCollection('savedForecasts');
  const normalized = normalizeDateValues(record);
  trackMongoOperation('insertOne', SAVED_FORECASTS_COLLECTION);
  await forecasts.insertOne(normalized);
  return normalized;
}

export async function getSavedForecastById(id: string): Promise<SavedForecastRecord | null> {
  const forecasts = await getCollection('savedForecasts');
  trackMongoOperation('findOne', SAVED_FORECASTS_COLLECTION);
  return forecasts.findOne({ id });
}

export async function getSavedForecastsForTeamId(
  teamId: string,
  limit = 50,
): Promise<SavedForecastRecord[]> {
  const forecasts = await getCollection('savedForecasts');
  trackMongoOperation('find', SAVED_FORECASTS_COLLECTION);
  return forecasts
    .find({ teamId })
    .sort({ savedAt: -1 })
    .limit(Math.max(1, Math.min(limit, 100)))
    .toArray();
}

export async function countSavedForecastsForTeamId(teamId: string): Promise<number> {
  const forecasts = await getCollection('savedForecasts');
  trackMongoOperation('countDocuments', SAVED_FORECASTS_COLLECTION);
  return forecasts.countDocuments({ teamId });
}

export async function deleteSavedForecast(id: string, teamId: string): Promise<boolean> {
  const forecasts = await getCollection('savedForecasts');
  trackMongoOperation('deleteOne', SAVED_FORECASTS_COLLECTION);
  const result = await forecasts.deleteOne({ id, teamId });
  return result.deletedCount > 0;
}
