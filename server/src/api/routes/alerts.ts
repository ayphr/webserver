import { json, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import {
  createAlert,
  deleteAlert,
  getAlertById,
  getAlertsForSerial,
  getDataPointStats,
  getDeviceBySerial,
  getIntegrationsForTeamId,
  updateAlert,
} from '../../lib/db';
import type { DeviceDocument } from '../../lib/db';
import { canManageTeam } from '../../lib/db/teams';
import { parseName, parseSerial } from '../../lib/deviceValidation';
import { parseIsoTimestamp } from '../../lib/deviceExportService';
import { evaluateAlert, sendTestAlert } from '../../lib/alerts';
import { MAX_DEVICE_QUERY_LENGTH } from '../../lib/deviceQueryService';
import { createRateLimiter, tooManyRequests } from '../../lib/rateLimit';
import { requireAlertsAndWebhooksPlan } from '../../lib/planAccess';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';
import { getTeamContext } from '../../lib/teamContext';
import { publishDataUpdateToScope } from '../../lib/dataRealtime';
import {
  ALERT_LOGIC,
  ALERT_MAX_CONDITIONS,
  ALERT_MAX_REPEAT_MINUTES,
  ALERT_METRICS,
  ALERT_MIN_REPEAT_MINUTES,
  ALERT_OPERATORS,
  validateAlertSqlQuery,
  type AlertCondition,
  type AlertKind,
  type AlertLogic,
  type AlertMetric,
  type AlertOperator,
  type DeviceAlert,
  type DataPoint,
  type User,
} from '@common';

const MAX_INTEGRATIONS_PER_ALERT = 20;
const DEFAULT_OFFLINE_THRESHOLD_MINUTES = 15;
const alertTestLimiter = createRateLimiter(60 * 1000, 5, 'alert-test');

function parseAlertKind(value: unknown): AlertKind | null {
  if (value === undefined) return 'sql';
  if (value === 'sql' || value === 'connectivity') return value;
  return null;
}

function parseOfflineThresholdMinutes(value: unknown): number | null {
  if (value === undefined) return DEFAULT_OFFLINE_THRESHOLD_MINUTES;
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  if (value < ALERT_MIN_REPEAT_MINUTES || value > ALERT_MAX_REPEAT_MINUTES) return null;
  return value;
}

function parseLogic(value: unknown): AlertLogic | null {
  if (typeof value !== 'string') return null;
  return (ALERT_LOGIC as readonly string[]).includes(value) ? (value as AlertLogic) : null;
}

function parseConditions(value: unknown): AlertCondition[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > ALERT_MAX_CONDITIONS) return null;

  const conditions: AlertCondition[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null;
    const item = entry as Record<string, unknown>;

    const metric = item.metric;
    if (typeof metric !== 'string' || !(ALERT_METRICS as readonly string[]).includes(metric)) return null;

    const operator = item.operator;
    if (typeof operator !== 'string' || !(ALERT_OPERATORS as readonly string[]).includes(operator)) return null;

    if (typeof item.value !== 'number' || !Number.isFinite(item.value)) return null;

    const needsTol =
      operator === 'within_abs' ||
      operator === 'outside_abs' ||
      operator === 'within_pct' ||
      operator === 'outside_pct';
    let tolerance: number | undefined;
    if (needsTol) {
      if (typeof item.tolerance !== 'number' || !Number.isFinite(item.tolerance) || item.tolerance < 0) return null;
      tolerance = item.tolerance;
    }

    conditions.push({
      metric: metric as AlertMetric,
      operator: operator as AlertOperator,
      value: item.value,
      ...(tolerance !== undefined ? { tolerance } : {}),
    });
  }

  return conditions;
}

function parseIntegrationIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_INTEGRATIONS_PER_ALERT) return null;
  if (!value.every((id): id is string => typeof id === 'string' && id.length > 0)) return null;
  return [...new Set(value)];
}

function parseRepeatInterval(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  if (value < ALERT_MIN_REPEAT_MINUTES || value > ALERT_MAX_REPEAT_MINUTES) return null;
  return value;
}

type ParsedMutedUntil = { ok: true; value: Date | null } | { ok: false };

function parseMutedUntil(value: unknown): ParsedMutedUntil {
  if (value === null) return { ok: true, value: null };
  const parsed = parseIsoTimestamp(value);
  return parsed ? { ok: true, value: parsed } : { ok: false };
}

function parseAlertQuery(value: unknown): { ok: true; query: string } | { ok: false; error: string } {
  if (typeof value !== 'string') return { ok: false, error: 'query must be a string' };
  const trimmed = value.trim();
  if (!trimmed) return { ok: false, error: 'query is required' };
  if (trimmed.length > MAX_DEVICE_QUERY_LENGTH) {
    return { ok: false, error: `query must be ${MAX_DEVICE_QUERY_LENGTH.toLocaleString()} characters or fewer` };
  }
  const validation = validateAlertSqlQuery(trimmed);
  if (!validation.valid || !validation.normalized) {
    return { ok: false, error: validation.error ?? 'invalid query' };
  }
  return { ok: true, query: validation.normalized };
}

type ScopedDevice = {
  device: DeviceDocument;
  scopeUuid: string;
  serial: number;
};

async function getScopedDevice(user: User, params: Record<string, string>): Promise<ScopedDevice | Response> {
  const serial = parseSerial(params.serial);
  if (serial === null) return json({ error: 'invalid serial' }, 400);

  const device = await getDeviceBySerial(serial);
  if (!device) return json({ error: 'not found' }, 404);

  const { scopeUuid } = await getTeamContext(user);
  if (device.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);

  return { device, scopeUuid, serial };
}

async function canManageAlerts(user: User): Promise<boolean> {
  const { team } = await getTeamContext(user);
  return Boolean(team && canManageTeam(user, team));
}

async function validateIntegrationIds(
  scopeUuid: string,
  ids: string[],
): Promise<string[] | null> {
  if (ids.length === 0) return [];

  const integrations = await getIntegrationsForTeamId(scopeUuid);
  const available = new Set(integrations.map((integration) => integration.id));
  if (!ids.every((id) => available.has(id))) return null;
  return ids;
}

function computeFiring(alert: DeviceAlert, device: DeviceDocument, latest: DataPoint | null): boolean {
  if (!alert.enabled) return false;
  if (alert.kind === 'connectivity') return Boolean(alert.firing);
  if (!latest) return false;
  return evaluateAlert(alert, device, latest);
}

const handleListAlerts = requireAuth(async (_request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  const scope = await getScopedDevice(user, params);
  if (scope instanceof Response) return scope;

  const [alerts, stats] = await Promise.all([
    getAlertsForSerial(scope.serial, scope.scopeUuid),
    getDataPointStats([scope.serial]),
  ]);

  const latest = stats.get(scope.serial)?.latest ?? null;
  const presented = alerts.map((alert) => ({ ...alert, firing: computeFiring(alert, scope.device, latest) }));

  return json({ alerts: presented });
});

const handleCreateAlert = requireAuth(async (request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  if (!(await canManageAlerts(user))) return json({ error: 'Forbidden' }, 403);

  const scope = await getScopedDevice(user, params);
  if (scope instanceof Response) return scope;

  const body = await readJsonBody(request);
  const name = parseName(body?.name);
  if (!name) return json({ error: 'invalid name' }, 400);

  const kind = parseAlertKind(body?.kind);
  if (!kind) return json({ error: 'invalid alert kind' }, 400);

  const integrationIds = parseIntegrationIds(body?.integrationIds ?? []);
  if (!integrationIds) return json({ error: 'invalid integrations' }, 400);

  const validIntegrationIds = await validateIntegrationIds(scope.scopeUuid, integrationIds);
  if (!validIntegrationIds) return json({ error: 'invalid integrations' }, 400);

  const repeatIntervalMinutes = parseRepeatInterval(body?.repeatIntervalMinutes);
  if (repeatIntervalMinutes === null) return json({ error: 'invalid repeat interval' }, 400);

  const enabled = body?.enabled === undefined ? true : body.enabled;
  if (typeof enabled !== 'boolean') return json({ error: 'invalid enabled' }, 400);

  let mutedUntil: Date | null = null;
  if (body?.mutedUntil !== undefined) {
    const parsedMutedUntil = parseMutedUntil(body.mutedUntil);
    if (!parsedMutedUntil.ok) return json({ error: 'invalid mutedUntil' }, 400);
    mutedUntil = parsedMutedUntil.value;
  }

  const now = new Date();
  let alert: DeviceAlert;

  if (kind === 'connectivity') {
    const offlineThresholdMinutes = parseOfflineThresholdMinutes(body?.offlineThresholdMinutes);
    if (offlineThresholdMinutes === null) return json({ error: 'invalid offline threshold' }, 400);

    const notifyOffline = body?.notifyOffline === undefined ? true : body.notifyOffline;
    if (typeof notifyOffline !== 'boolean') return json({ error: 'invalid notifyOffline' }, 400);

    const notifyOnline = body?.notifyOnline === undefined ? true : body.notifyOnline;
    if (typeof notifyOnline !== 'boolean') return json({ error: 'invalid notifyOnline' }, 400);

    if (!notifyOffline && !notifyOnline) {
      return json({ error: 'Enable offline and/or back online notifications' }, 400);
    }

    const repeatWhileOffline = body?.repeatWhileOffline === undefined ? false : body.repeatWhileOffline;
    if (typeof repeatWhileOffline !== 'boolean') return json({ error: 'invalid repeatWhileOffline' }, 400);

    alert = {
      id: crypto.randomUUID(),
      serial: scope.serial,
      teamId: scope.scopeUuid,
      name,
      enabled,
      kind: 'connectivity',
      offlineThresholdMinutes,
      notifyOffline,
      notifyOnline,
      repeatWhileOffline,
      offlineSince: null,
      offlineNotifiedAt: null,
      integrationIds: validIntegrationIds,
      repeatIntervalMinutes,
      firing: false,
      mutedUntil,
      createdAt: now,
      updatedAt: now,
    };
  } else {
    let query: string | undefined;
    let logic: AlertLogic | undefined;
    let conditions: AlertCondition[] | undefined;

    if (body?.query !== undefined) {
      const parsedQuery = parseAlertQuery(body.query);
      if (!parsedQuery.ok) return json({ error: parsedQuery.error }, 400);
      query = parsedQuery.query;
    } else {
      const parsedLogic = parseLogic(body?.logic);
      if (!parsedLogic) return json({ error: 'query is required' }, 400);
      const parsedConditions = parseConditions(body?.conditions);
      if (!parsedConditions) return json({ error: 'invalid conditions' }, 400);
      logic = parsedLogic;
      conditions = parsedConditions;
    }

    alert = {
      id: crypto.randomUUID(),
      serial: scope.serial,
      teamId: scope.scopeUuid,
      name,
      enabled,
      kind: 'sql',
      ...(query !== undefined ? { query } : {}),
      ...(logic !== undefined ? { logic } : {}),
      ...(conditions !== undefined ? { conditions } : {}),
      integrationIds: validIntegrationIds,
      repeatIntervalMinutes,
      firing: false,
      mutedUntil,
      createdAt: now,
      updatedAt: now,
    };
  }

  const created = await createAlert(alert);
  publishDataUpdateToScope(scope.scopeUuid, 'alerts', scope.serial);
  const stats = await getDataPointStats([scope.serial]);
  const latest = stats.get(scope.serial)?.latest ?? null;
  return json({ alert: { ...created, firing: computeFiring(created, scope.device, latest) } }, 201);
});

const handleUpdateAlert = requireAuth(async (request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  if (!(await canManageAlerts(user))) return json({ error: 'Forbidden' }, 403);

  const scope = await getScopedDevice(user, params);
  if (scope instanceof Response) return scope;

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const existing = await getAlertById(id);
  if (!existing) return json({ error: 'not found' }, 404);
  if (existing.teamId !== scope.scopeUuid || existing.serial !== scope.serial) {
    return json({ error: 'forbidden' }, 403);
  }

  const body = await readJsonBody(request);
  const updates: Partial<DeviceAlert> = {};
  const existingKind: AlertKind = existing.kind === 'connectivity' ? 'connectivity' : 'sql';

  if (body?.name !== undefined) {
    const name = parseName(body.name);
    if (!name) return json({ error: 'invalid name' }, 400);
    updates.name = name;
  }

  if (body?.kind !== undefined) {
    const requestedKind = parseAlertKind(body.kind);
    if (!requestedKind) return json({ error: 'invalid alert kind' }, 400);
    if (requestedKind !== existingKind) {
      return json({ error: 'cannot change alert kind' }, 400);
    }
  }

  let rulesChanged = false;
  const unsetFields: Array<keyof DeviceAlert> = [];

  if (existingKind === 'connectivity') {
    if (body?.offlineThresholdMinutes !== undefined) {
      const offlineThresholdMinutes = parseOfflineThresholdMinutes(body.offlineThresholdMinutes);
      if (offlineThresholdMinutes === null) return json({ error: 'invalid offline threshold' }, 400);
      updates.offlineThresholdMinutes = offlineThresholdMinutes;
      rulesChanged = true;
    }
    if (body?.notifyOffline !== undefined) {
      if (typeof body.notifyOffline !== 'boolean') return json({ error: 'invalid notifyOffline' }, 400);
      updates.notifyOffline = body.notifyOffline;
    }
    if (body?.notifyOnline !== undefined) {
      if (typeof body.notifyOnline !== 'boolean') return json({ error: 'invalid notifyOnline' }, 400);
      updates.notifyOnline = body.notifyOnline;
    }
    if (body?.repeatWhileOffline !== undefined) {
      if (typeof body.repeatWhileOffline !== 'boolean') return json({ error: 'invalid repeatWhileOffline' }, 400);
      updates.repeatWhileOffline = body.repeatWhileOffline;
    }
    const nextOffline = updates.notifyOffline ?? existing.notifyOffline ?? true;
    const nextOnline = updates.notifyOnline ?? existing.notifyOnline ?? true;
    if (!nextOffline && !nextOnline) {
      return json({ error: 'Enable offline and/or back online notifications' }, 400);
    }
  } else {
    if (body?.query !== undefined) {
      const parsedQuery = parseAlertQuery(body.query);
      if (!parsedQuery.ok) return json({ error: parsedQuery.error }, 400);
      updates.query = parsedQuery.query;
      unsetFields.push('logic', 'conditions');
      rulesChanged = true;
    }

    if (body?.query === undefined && body?.logic !== undefined) {
      const logic = parseLogic(body.logic);
      if (!logic) return json({ error: 'invalid logic' }, 400);
      updates.logic = logic;
      rulesChanged = true;
    }

    if (body?.query === undefined && body?.conditions !== undefined) {
      const conditions = parseConditions(body.conditions);
      if (!conditions) return json({ error: 'invalid conditions' }, 400);
      updates.conditions = conditions;
      rulesChanged = true;
    }
  }

  if (body?.integrationIds !== undefined) {
    const integrationIds = parseIntegrationIds(body.integrationIds);
    if (!integrationIds) return json({ error: 'invalid integrations' }, 400);
    const validIntegrationIds = await validateIntegrationIds(scope.scopeUuid, integrationIds);
    if (!validIntegrationIds) return json({ error: 'invalid integrations' }, 400);
    updates.integrationIds = validIntegrationIds;
  }

  if (body?.repeatIntervalMinutes !== undefined) {
    const repeatIntervalMinutes = parseRepeatInterval(body.repeatIntervalMinutes);
    if (repeatIntervalMinutes === null) return json({ error: 'invalid repeat interval' }, 400);
    updates.repeatIntervalMinutes = repeatIntervalMinutes;
  }

  if (body?.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') return json({ error: 'invalid enabled' }, 400);
    updates.enabled = body.enabled;
    if (!body.enabled) {
      updates.firing = false;
      if (existingKind === 'connectivity') {
        updates.offlineSince = null;
        updates.offlineNotifiedAt = null;
      }
    }
  }

  if (body?.mutedUntil !== undefined) {
    const parsedMutedUntil = parseMutedUntil(body.mutedUntil);
    if (!parsedMutedUntil.ok) return json({ error: 'invalid mutedUntil' }, 400);
    updates.mutedUntil = parsedMutedUntil.value;
  }

  if (rulesChanged) {
    updates.firing = false;
    if (existingKind === 'connectivity') {
      updates.offlineSince = null;
      updates.offlineNotifiedAt = null;
    }
  }

  const updated = await updateAlert(id, updates, unsetFields);
  if (!updated) return json({ error: 'not found' }, 404);
  publishDataUpdateToScope(scope.scopeUuid, 'alerts', scope.serial);

  const stats = await getDataPointStats([scope.serial]);
  const latest = stats.get(scope.serial)?.latest ?? null;

  return json({ alert: { ...updated, firing: computeFiring(updated, scope.device, latest) } });
});

const handleDeleteAlert = requireAuth(async (_request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  if (!(await canManageAlerts(user))) return json({ error: 'Forbidden' }, 403);

  const scope = await getScopedDevice(user, params);
  if (scope instanceof Response) return scope;

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const existing = await getAlertById(id);
  if (!existing) return json({ error: 'not found' }, 404);
  if (existing.teamId !== scope.scopeUuid || existing.serial !== scope.serial) {
    return json({ error: 'forbidden' }, 403);
  }

  const deleted = await deleteAlert(id, scope.scopeUuid);
  if (!deleted) return json({ error: 'not found' }, 404);
  publishDataUpdateToScope(scope.scopeUuid, 'alerts', scope.serial);
  return json({ deleted: true });
});

const handleTestDeviceAlert = requireAuth(async (_request, user: User, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const planError = await requireAlertsAndWebhooksPlan(user);
  if (planError) return planError;

  if (!(await canManageAlerts(user))) return json({ error: 'Forbidden' }, 403);

  const scope = await getScopedDevice(user, params);
  if (scope instanceof Response) return scope;

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const rateCheck = await alertTestLimiter.check(`user:${user.uuid}:alert:${id}`);
  if (!rateCheck.allowed) return tooManyRequests(rateCheck.retryAfterMs);

  const alert = await getAlertById(id);
  if (!alert) return json({ error: 'not found' }, 404);
  if (alert.teamId !== scope.scopeUuid || alert.serial !== scope.serial) {
    return json({ error: 'forbidden' }, 403);
  }

  let latest: DataPoint | null = null;
  if (alert.kind !== 'connectivity') {
    const stats = await getDataPointStats([scope.serial]);
    latest = stats.get(scope.serial)?.latest ?? null;
    if (!latest) return json({ error: 'no readings available' }, 400);
  }

  const integrations = await getIntegrationsForTeamId(scope.scopeUuid);
  const results = await sendTestAlert(alert, scope.device, latest, integrations);
  return json({ results });
});

export {
  handleTestDeviceAlert,
  handleListAlerts as handleAlertsList,
  handleCreateAlert as handleAlertCreate,
  handleUpdateAlert as handleAlertUpdate,
  handleDeleteAlert as handleAlertDelete,
};
