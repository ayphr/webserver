import {
  getCollection,
  trackMongoOperation,
  SAVED_FORECASTS_COLLECTION,
  FORECAST_PRESETS_COLLECTION,
  FORECAST_RULES_COLLECTION,
  normalizeDateValues,
} from './internal';
import type {
  ForecastPresetRecord,
  ForecastThresholdRuleRecord,
  SavedForecastRecord,
  SavedForecastSummary,
} from '@common';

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

export function toSavedForecastSummary(record: SavedForecastRecord): SavedForecastSummary {
  return {
    id: record.id,
    teamId: record.teamId,
    createdByUuid: record.createdByUuid,
    createdByUsername: record.createdByUsername,
    label: record.label,
    notes: record.notes,
    deviceSerial: record.deviceSerial,
    deviceName: record.deviceName,
    savedAt: record.savedAt,
    config: record.config,
    anchorTimestamp: record.anchorTimestamp,
    horizonCount: record.horizonCount ?? record.output?.horizons?.length ?? 0,
    topAlgorithm: record.topAlgorithm ?? record.output?.activeRegime?.topAlgorithms?.[0],
  };
}

export async function getSavedForecastSummariesForTeamId(
  teamId: string,
  limit = 50,
): Promise<SavedForecastSummary[]> {
  const forecasts = await getCollection('savedForecasts');
  trackMongoOperation('find', SAVED_FORECASTS_COLLECTION);
  const docs = await forecasts
    .find({ teamId }, { projection: { output: 0 } })
    .sort({ savedAt: -1 })
    .limit(Math.max(1, Math.min(limit, 100)))
    .toArray();
  return docs.map((doc) => ({
    id: doc.id,
    teamId: doc.teamId,
    createdByUuid: doc.createdByUuid,
    createdByUsername: doc.createdByUsername,
    label: doc.label,
    notes: doc.notes,
    deviceSerial: doc.deviceSerial,
    deviceName: doc.deviceName,
    savedAt: doc.savedAt,
    config: doc.config,
    anchorTimestamp: doc.anchorTimestamp,
    horizonCount: doc.horizonCount ?? 0,
    topAlgorithm: doc.topAlgorithm,
  }));
}

export async function updateSavedForecast(
  id: string,
  teamId: string,
  updates: { label?: string; notes?: string },
): Promise<SavedForecastSummary | null> {
  const forecasts = await getCollection('savedForecasts');
  const setFields: Record<string, unknown> = {};
  if (updates.label !== undefined) setFields.label = updates.label;
  if (updates.notes !== undefined) setFields.notes = updates.notes;

  trackMongoOperation('findOneAndUpdate', SAVED_FORECASTS_COLLECTION);
  const doc = await forecasts.findOneAndUpdate(
    { id, teamId },
    { $set: setFields },
    { returnDocument: 'after', projection: { output: 0 } },
  );
  if (!doc) return null;
  return {
    id: doc.id,
    teamId: doc.teamId,
    createdByUuid: doc.createdByUuid,
    createdByUsername: doc.createdByUsername,
    label: doc.label,
    notes: doc.notes,
    deviceSerial: doc.deviceSerial,
    deviceName: doc.deviceName,
    savedAt: doc.savedAt,
    config: doc.config,
    anchorTimestamp: doc.anchorTimestamp,
    horizonCount: doc.horizonCount ?? 0,
    topAlgorithm: doc.topAlgorithm,
  };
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

/* ---- Presets ---- */

export async function createForecastPreset(preset: ForecastPresetRecord): Promise<ForecastPresetRecord> {
  const presets = await getCollection('forecastPresets');
  const normalized = normalizeDateValues(preset);
  trackMongoOperation('insertOne', FORECAST_PRESETS_COLLECTION);
  await presets.insertOne(normalized);
  return normalized;
}

export async function getForecastPresetsForTeamId(
  teamId: string,
  limit = 30,
): Promise<ForecastPresetRecord[]> {
  const presets = await getCollection('forecastPresets');
  trackMongoOperation('find', FORECAST_PRESETS_COLLECTION);
  return presets
    .find({ teamId })
    .sort({ createdAt: -1 })
    .limit(Math.max(1, Math.min(limit, 100)))
    .toArray();
}

export async function getForecastPresetById(id: string): Promise<ForecastPresetRecord | null> {
  const presets = await getCollection('forecastPresets');
  trackMongoOperation('findOne', FORECAST_PRESETS_COLLECTION);
  return presets.findOne({ id });
}

export async function countForecastPresetsForTeamId(teamId: string): Promise<number> {
  const presets = await getCollection('forecastPresets');
  trackMongoOperation('countDocuments', FORECAST_PRESETS_COLLECTION);
  return presets.countDocuments({ teamId });
}

export async function deleteForecastPreset(id: string, teamId: string): Promise<boolean> {
  const presets = await getCollection('forecastPresets');
  trackMongoOperation('deleteOne', FORECAST_PRESETS_COLLECTION);
  const result = await presets.deleteOne({ id, teamId });
  return result.deletedCount > 0;
}

/* ---- Threshold rules ---- */

export async function createForecastRule(
  rule: ForecastThresholdRuleRecord,
): Promise<ForecastThresholdRuleRecord> {
  const rules = await getCollection('forecastRules');
  const normalized = normalizeDateValues(rule);
  trackMongoOperation('insertOne', FORECAST_RULES_COLLECTION);
  await rules.insertOne(normalized);
  return normalized;
}

export async function getForecastRulesForTeamId(
  teamId: string,
  limit = 50,
): Promise<ForecastThresholdRuleRecord[]> {
  const rules = await getCollection('forecastRules');
  trackMongoOperation('find', FORECAST_RULES_COLLECTION);
  return rules
    .find({ teamId })
    .sort({ createdAt: 1 })
    .limit(Math.max(1, Math.min(limit, 100)))
    .toArray();
}

export async function getForecastRuleById(id: string): Promise<ForecastThresholdRuleRecord | null> {
  const rules = await getCollection('forecastRules');
  trackMongoOperation('findOne', FORECAST_RULES_COLLECTION);
  return rules.findOne({ id });
}

export async function countForecastRulesForTeamId(teamId: string): Promise<number> {
  const rules = await getCollection('forecastRules');
  trackMongoOperation('countDocuments', FORECAST_RULES_COLLECTION);
  return rules.countDocuments({ teamId });
}

export async function deleteForecastRule(id: string, teamId: string): Promise<boolean> {
  const rules = await getCollection('forecastRules');
  trackMongoOperation('deleteOne', FORECAST_RULES_COLLECTION);
  const result = await rules.deleteOne({ id, teamId });
  return result.deletedCount > 0;
}
