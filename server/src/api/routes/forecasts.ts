import { json, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import {
  countSavedForecastsForTeamId,
  createSavedForecast,
  deleteSavedForecast,
  getDeviceBySerial,
  getSavedForecastById,
  getSavedForecastsForTeamId,
} from '../../lib/db';
import { getTeamContext } from '../../lib/teamContext';
import {
  MAX_SAVED_FORECASTS_PER_TEAM,
  type ForecastOutput,
  type SavedForecastConfig,
  type SavedForecastCreateInput,
  type SavedForecastOffsetMode,
  type SavedForecastRecord,
  type User,
} from '@common';

const MAX_LABEL_LENGTH = 80;
const MAX_DEVICE_NAME_LENGTH = 100;
const MAX_HORIZONS = 5000;
const MAX_HISTORY_DAYS = 3650;
const MAX_HORIZON_MINUTES = 14 * 24 * 60;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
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

  if (!body.config || typeof body.config !== 'object') {
    return { ok: false, error: 'invalid config' };
  }
  const cfg = body.config as Record<string, unknown>;
  const cfgLabel = typeof cfg.label === 'string' ? cfg.label.trim() : label;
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

  const config: SavedForecastConfig = {
    label: cfgLabel.slice(0, MAX_LABEL_LENGTH),
    horizonMinutes: Math.round(horizonMinutes),
    historyDays: Math.round(historyDays),
    offsetMode: offsetMode as SavedForecastOffsetMode,
    offsets: {
      temperatureC: off.temperatureC,
      humidityPct: off.humidityPct,
      pressureHpa: off.pressureHpa,
    },
  };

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
      deviceSerial: deviceSerial as number,
      deviceName,
      config,
      anchorTimestamp,
      output: body.output as ForecastOutput,
    },
  };
}

const handleListMine = requireAuth(async (_request, user: User) => {
  const { scopeUuid } = await getTeamContext(user);
  const forecasts = await getSavedForecastsForTeamId(scopeUuid, MAX_SAVED_FORECASTS_PER_TEAM);
  return json({ forecasts });
});

const handleCreate = requireAuth(async (request, user: User) => {
  const body = await readJsonBody(request);
  const parsed = parseSavedForecastInput(body);
  if (!parsed.ok) {
    return json({ error: parsed.error }, 400);
  }

  const { scopeUuid } = await getTeamContext(user);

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
    deviceSerial: parsed.value.deviceSerial,
    deviceName: parsed.value.deviceName,
    savedAt: new Date(),
    config: parsed.value.config,
    anchorTimestamp: parsed.value.anchorTimestamp,
    output: parsed.value.output,
  };

  const created = await createSavedForecast(record);
  return json({ forecast: created }, 201);
});

const handleDelete = requireAuth(async (_request, user: User, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const { scopeUuid } = await getTeamContext(user);

  const existing = await getSavedForecastById(id);
  if (!existing) return json({ error: 'not found' }, 404);
  if (existing.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);

  const deleted = await deleteSavedForecast(id, scopeUuid);
  if (!deleted) return json({ error: 'not found' }, 404);
  return json({ deleted: true });
});

export {
  handleListMine as handleSavedForecastsListMine,
  handleCreate as handleSavedForecastCreate,
  handleDelete as handleSavedForecastDelete,
};
