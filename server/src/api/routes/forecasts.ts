import { json, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import {
  countForecastPresetsForTeamId,
  countForecastRulesForTeamId,
  countSavedForecastsForTeamId,
  createForecastPreset,
  createForecastRule,
  createSavedForecast,
  deleteForecastPreset,
  deleteForecastRule,
  deleteSavedForecast,
  getDeviceBySerial,
  getForecastPresetById,
  getForecastPresetsForTeamId,
  getForecastRuleById,
  getForecastRulesForTeamId,
  getSavedForecastById,
  getSavedForecastSummariesForTeamId,
  toSavedForecastSummary,
  updateSavedForecast,
} from '../../lib/db';
import { getTeamContext } from '../../lib/teamContext';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';
import {
  MAX_FORECAST_PRESETS_PER_TEAM,
  MAX_FORECAST_RULES_PER_TEAM,
  MAX_SAVED_FORECASTS_PER_TEAM,
  type ForecastOutput,
  type ForecastPresetCreateInput,
  type ForecastPresetRecord,
  type ForecastThresholdRuleCreateInput,
  type ForecastThresholdRuleRecord,
  type SavedForecastConfig,
  type SavedForecastCreateInput,
  type SavedForecastOffsetMode,
  type SavedForecastRecord,
  type SavedForecastUpdateInput,
  type User,
} from '@common';

const MAX_LABEL_LENGTH = 80;
const MAX_NOTES_LENGTH = 500;
const MAX_DEVICE_NAME_LENGTH = 100;
const MAX_HORIZONS = 5000;
const MAX_HISTORY_DAYS = 3650;
const MAX_HORIZON_MINUTES = 14 * 24 * 60;
const VALID_METRICS = new Set([
  'temperature',
  'humidity',
  'pressure',
  'dewPoint',
  'wetBulb',
  'vapourPressureDeficit',
  'mixingRatio',
  'absoluteHumidity',
  'enthalpy',
  'moistAirDensity',
  'saturationVapourPressure',
  'actualVapourPressure',
]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseConfig(raw: unknown, fallbackLabel: string): { ok: true; value: SavedForecastConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'invalid config' };
  }
  const cfg = raw as Record<string, unknown>;
  const cfgLabel = typeof cfg.label === 'string' && cfg.label.trim() ? cfg.label.trim() : fallbackLabel;
  const horizonMinutes = cfg.horizonMinutes;
  const historyDays = cfg.historyDays;
  const offsetMode = cfg.offsetMode;

  if (!isFiniteNumber(horizonMinutes) || horizonMinutes < 1 || horizonMinutes > MAX_HORIZON_MINUTES) {
    return { ok: false, error: 'invalid horizonMinutes' };
  }
  if (!isFiniteNumber(historyDays) || historyDays < 1 || historyDays > MAX_HISTORY_DAYS) {
    return { ok: false, error: 'invalid historyDays' };
  }
  if (offsetMode !== 'bias' && offsetMode !== 'psychrometric') {
    return { ok: false, error: 'invalid offsetMode' };
  }
  if (!cfg.offsets || typeof cfg.offsets !== 'object') {
    return { ok: false, error: 'invalid offsets' };
  }
  const off = cfg.offsets as Record<string, unknown>;
  if (!isFiniteNumber(off.temperatureC) || !isFiniteNumber(off.humidityPct) || !isFiniteNumber(off.pressureHpa)) {
    return { ok: false, error: 'invalid offset values' };
  }

  return {
    ok: true,
    value: {
      label: cfgLabel.slice(0, MAX_LABEL_LENGTH),
      horizonMinutes: Math.round(horizonMinutes),
      historyDays: Math.round(historyDays),
      offsetMode: offsetMode as SavedForecastOffsetMode,
      offsets: {
        temperatureC: off.temperatureC,
        humidityPct: off.humidityPct,
        pressureHpa: off.pressureHpa,
      },
    },
  };
}

export function parseSavedForecastInput(raw: unknown): { ok: true; value: SavedForecastCreateInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'invalid payload' };
  }
  const body = raw as Record<string, unknown>;

  const label = typeof body.label === 'string' ? body.label.trim() : '';
  if (!label || label.length > MAX_LABEL_LENGTH) {
    return { ok: false, error: 'invalid label' };
  }

  let notes: string | undefined;
  if (body.notes !== undefined) {
    if (typeof body.notes !== 'string' || body.notes.length > MAX_NOTES_LENGTH) {
      return { ok: false, error: 'invalid notes' };
    }
    notes = body.notes.trim() || undefined;
  }

  const deviceSerial = body.deviceSerial;
  if (!Number.isInteger(deviceSerial) || (deviceSerial as number) <= 0) {
    return { ok: false, error: 'invalid deviceSerial' };
  }

  const deviceName = typeof body.deviceName === 'string' ? body.deviceName.trim() : '';
  if (!deviceName || deviceName.length > MAX_DEVICE_NAME_LENGTH) {
    return { ok: false, error: 'invalid deviceName' };
  }

  const anchorTimestamp = body.anchorTimestamp;
  if (!isFiniteNumber(anchorTimestamp) || anchorTimestamp <= 0) {
    return { ok: false, error: 'invalid anchorTimestamp' };
  }

  const configResult = parseConfig(body.config, label);
  if (!configResult.ok) return configResult;

  if (!body.output || typeof body.output !== 'object') {
    return { ok: false, error: 'invalid output' };
  }
  const out = body.output as Record<string, unknown>;
  if (!Array.isArray(out.horizons) || out.horizons.length === 0 || out.horizons.length > MAX_HORIZONS) {
    return { ok: false, error: 'invalid forecast horizons' };
  }
  if (!out.activeRegime || typeof out.activeRegime !== 'object') {
    return { ok: false, error: 'invalid activeRegime' };
  }

  return {
    ok: true,
    value: {
      label,
      notes,
      deviceSerial: deviceSerial as number,
      deviceName,
      config: configResult.value,
      anchorTimestamp,
      output: body.output as ForecastOutput,
    },
  };
}

export function parseSavedForecastUpdate(raw: unknown): { ok: true; value: SavedForecastUpdateInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'invalid payload' };
  }
  const body = raw as Record<string, unknown>;
  const updates: SavedForecastUpdateInput = {};

  if (body.label !== undefined) {
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    if (!label || label.length > MAX_LABEL_LENGTH) {
      return { ok: false, error: 'invalid label' };
    }
    updates.label = label;
  }

  if (body.notes !== undefined) {
    if (typeof body.notes !== 'string' || body.notes.length > MAX_NOTES_LENGTH) {
      return { ok: false, error: 'invalid notes' };
    }
    updates.notes = body.notes.trim();
  }

  if (updates.label === undefined && updates.notes === undefined) {
    return { ok: false, error: 'no updates provided' };
  }

  return { ok: true, value: updates };
}

export function parseForecastPresetInput(raw: unknown): { ok: true; value: ForecastPresetCreateInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'invalid payload' };
  }
  const body = raw as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > MAX_LABEL_LENGTH) {
    return { ok: false, error: 'invalid name' };
  }
  const configResult = parseConfig(body.config, name);
  if (!configResult.ok) return configResult;

  if (!Array.isArray(body.metrics) || body.metrics.length === 0) {
    return { ok: false, error: 'invalid metrics' };
  }
  const metrics = body.metrics.filter((m): m is string => typeof m === 'string' && VALID_METRICS.has(m));
  if (metrics.length === 0) {
    return { ok: false, error: 'invalid metrics' };
  }

  return {
    ok: true,
    value: {
      name,
      config: configResult.value,
      metrics,
      showBands: typeof body.showBands === 'boolean' ? body.showBands : true,
    },
  };
}

export function parseForecastRuleInput(raw: unknown): { ok: true; value: ForecastThresholdRuleCreateInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'invalid payload' };
  }
  const body = raw as Record<string, unknown>;
  const metric = typeof body.metric === 'string' ? body.metric : '';
  if (!VALID_METRICS.has(metric)) {
    return { ok: false, error: 'invalid metric' };
  }
  const operator = body.operator;
  if (operator !== '>' && operator !== '<') {
    return { ok: false, error: 'invalid operator' };
  }
  if (!isFiniteNumber(body.threshold)) {
    return { ok: false, error: 'invalid threshold' };
  }
  return {
    ok: true,
    value: { metric, operator, threshold: body.threshold },
  };
}

function canMutateOwnedItem(createdByUuid: string, userUuid: string, inTeam: boolean, role?: string): boolean {
  if (createdByUuid === userUuid) return true;
  if (inTeam && role === 'manager') return true;
  return false;
}

/* ---- Saved forecasts CRUD ---- */

const handleListMine = requireAuth(async (_request, user: User) => {
  const { scopeUuid } = await getTeamContext(user);
  const forecasts = await getSavedForecastSummariesForTeamId(scopeUuid, MAX_SAVED_FORECASTS_PER_TEAM);
  return json({ forecasts });
});

const handleGet = requireAuth(async (_request, user: User, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const { scopeUuid } = await getTeamContext(user);
  const forecast = await getSavedForecastById(id);
  if (!forecast) return json({ error: 'not found' }, 404);
  if (forecast.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);

  return json({ forecast });
});

const handleCreate = requireAuth(async (request, user: User) => {
  const { scopeUuid, team } = await getTeamContext(user);
  if (!(await isFeatureFlagEnabled('forecasts.enabled', { team, user }))) {
    return featureFlagDisabledResponse('forecasts.enabled');
  }
  const body = await readJsonBody(request);
  const parsed = parseSavedForecastInput(body);
  if (!parsed.ok) {
    return json({ error: parsed.error }, 400);
  }

  const device = await getDeviceBySerial(parsed.value.deviceSerial);
  if (!device || device.teamId !== scopeUuid) {
    return json({ error: 'device not found' }, 404);
  }

  const count = await countSavedForecastsForTeamId(scopeUuid);
  if (count >= MAX_SAVED_FORECASTS_PER_TEAM) {
    return json({ error: `saved forecast limit reached (${MAX_SAVED_FORECASTS_PER_TEAM})` }, 409);
  }

  const record: SavedForecastRecord = {
    id: crypto.randomUUID(),
    teamId: scopeUuid,
    createdByUuid: user.uuid,
    createdByUsername: user.username,
    label: parsed.value.label,
    notes: parsed.value.notes,
    deviceSerial: parsed.value.deviceSerial,
    deviceName: parsed.value.deviceName,
    savedAt: new Date(),
    config: parsed.value.config,
    anchorTimestamp: parsed.value.anchorTimestamp,
    horizonCount: parsed.value.output.horizons.length,
    topAlgorithm: parsed.value.output.activeRegime.topAlgorithms[0],
    output: parsed.value.output,
  };

  const created = await createSavedForecast(record);
  return json({ forecast: created, summary: toSavedForecastSummary(created) }, 201);
});

const handleUpdate = requireAuth(async (request, user: User, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const body = await readJsonBody(request);
  const parsed = parseSavedForecastUpdate(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  const { scopeUuid, team, role } = await getTeamContext(user);
  const existing = await getSavedForecastById(id);
  if (!existing) return json({ error: 'not found' }, 404);
  if (existing.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);
  if (!canMutateOwnedItem(existing.createdByUuid, user.uuid, Boolean(team), role)) {
    return json({ error: 'only the creator or a team manager can edit this run' }, 403);
  }

  const updated = await updateSavedForecast(id, scopeUuid, parsed.value);
  if (!updated) return json({ error: 'not found' }, 404);
  return json({ forecast: updated });
});

const handleDelete = requireAuth(async (_request, user: User, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const { scopeUuid, team, role } = await getTeamContext(user);
  const existing = await getSavedForecastById(id);
  if (!existing) return json({ error: 'not found' }, 404);
  if (existing.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);
  if (!canMutateOwnedItem(existing.createdByUuid, user.uuid, Boolean(team), role)) {
    return json({ error: 'only the creator or a team manager can delete this run' }, 403);
  }

  const deleted = await deleteSavedForecast(id, scopeUuid);
  if (!deleted) return json({ error: 'not found' }, 404);
  return json({ deleted: true });
});

/* ---- Config presets CRUD ---- */

const handlePresetsList = requireAuth(async (_request, user: User) => {
  const { scopeUuid } = await getTeamContext(user);
  const presets = await getForecastPresetsForTeamId(scopeUuid, MAX_FORECAST_PRESETS_PER_TEAM);
  return json({ presets });
});

const handlePresetCreate = requireAuth(async (request, user: User) => {
  const body = await readJsonBody(request);
  const parsed = parseForecastPresetInput(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  const { scopeUuid } = await getTeamContext(user);
  const count = await countForecastPresetsForTeamId(scopeUuid);
  if (count >= MAX_FORECAST_PRESETS_PER_TEAM) {
    return json({ error: `preset limit reached (${MAX_FORECAST_PRESETS_PER_TEAM})` }, 409);
  }

  const preset: ForecastPresetRecord = {
    id: crypto.randomUUID(),
    teamId: scopeUuid,
    createdByUuid: user.uuid,
    createdByUsername: user.username,
    name: parsed.value.name,
    config: parsed.value.config,
    metrics: parsed.value.metrics,
    showBands: parsed.value.showBands,
    createdAt: new Date(),
  };

  const created = await createForecastPreset(preset);
  return json({ preset: created }, 201);
});

const handlePresetDelete = requireAuth(async (_request, user: User, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const { scopeUuid, team, role } = await getTeamContext(user);
  const existing = await getForecastPresetById(id);
  if (!existing) return json({ error: 'not found' }, 404);
  if (existing.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);
  if (!canMutateOwnedItem(existing.createdByUuid, user.uuid, Boolean(team), role)) {
    return json({ error: 'only the creator or a team manager can delete this preset' }, 403);
  }

  const deleted = await deleteForecastPreset(id, scopeUuid);
  if (!deleted) return json({ error: 'not found' }, 404);
  return json({ deleted: true });
});

/* ---- Threshold rules CRUD ---- */

const handleRulesList = requireAuth(async (_request, user: User) => {
  const { scopeUuid } = await getTeamContext(user);
  const rules = await getForecastRulesForTeamId(scopeUuid, MAX_FORECAST_RULES_PER_TEAM);
  return json({ rules });
});

const handleRuleCreate = requireAuth(async (request, user: User) => {
  const body = await readJsonBody(request);
  const parsed = parseForecastRuleInput(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  const { scopeUuid } = await getTeamContext(user);
  const count = await countForecastRulesForTeamId(scopeUuid);
  if (count >= MAX_FORECAST_RULES_PER_TEAM) {
    return json({ error: `threshold rule limit reached (${MAX_FORECAST_RULES_PER_TEAM})` }, 409);
  }

  const rule: ForecastThresholdRuleRecord = {
    id: crypto.randomUUID(),
    teamId: scopeUuid,
    createdByUuid: user.uuid,
    createdByUsername: user.username,
    metric: parsed.value.metric,
    operator: parsed.value.operator,
    threshold: parsed.value.threshold,
    createdAt: new Date(),
  };

  const created = await createForecastRule(rule);
  return json({ rule: created }, 201);
});

const handleRuleDelete = requireAuth(async (_request, user: User, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const { scopeUuid, team, role } = await getTeamContext(user);
  const existing = await getForecastRuleById(id);
  if (!existing) return json({ error: 'not found' }, 404);
  if (existing.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);
  if (!canMutateOwnedItem(existing.createdByUuid, user.uuid, Boolean(team), role)) {
    return json({ error: 'only the creator or a team manager can delete this rule' }, 403);
  }

  const deleted = await deleteForecastRule(id, scopeUuid);
  if (!deleted) return json({ error: 'not found' }, 404);
  return json({ deleted: true });
});

export {
  handleListMine as handleSavedForecastsListMine,
  handleGet as handleSavedForecastGet,
  handleCreate as handleSavedForecastCreate,
  handleUpdate as handleSavedForecastUpdate,
  handleDelete as handleSavedForecastDelete,
  handlePresetsList as handleForecastPresetsList,
  handlePresetCreate as handleForecastPresetCreate,
  handlePresetDelete as handleForecastPresetDelete,
  handleRulesList as handleForecastRulesList,
  handleRuleCreate as handleForecastRuleCreate,
  handleRuleDelete as handleForecastRuleDelete,
};
