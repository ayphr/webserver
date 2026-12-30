import type {
  AlertCondition,
  AlertLogic,
  AlertTestResult,
  DataPoint,
  DeviceAlert,
  Integration,
  Team,
} from '@common';
import { evaluateAlertConditions, formatAlertCondition, validateAlertSqlQuery } from '@common';
import {
  getAlertsForSerial,
  getDeviceBySerial,
  getEnabledConnectivityAlerts,
  getIntegrationsForTeamId,
  updateAlert,
} from './db';
import { getCollection, trackMongoOperation, ALERTS_COLLECTION } from './db/internal';
import { claimSmsQuota, refundSmsQuota } from './db/smsUsage';
import type { DeviceDocument } from './db';
import { getTeamById } from './db/teams';
import { getTeamSmsLimit, teamSupportsAlertsAndWebhooks, teamSupportsSmsAlerting } from './planAccess';
import { executeSqlQuery } from './sqlExecutor';
import { createLogger } from './logger';
import { postToPinnedWebhook } from './webhookUrl';
import { countSmsParts, sendSms, toGsm7Text } from './sms';
import { isFeatureFlagEnabled } from './featureFlags';
import { publishDataUpdateToScope } from './dataRealtime';

const log = createLogger('alerts');

const WEBHOOK_TIMEOUT_MS = 10_000;
const DEFAULT_OFFLINE_THRESHOLD_MINUTES = 15;

export type ConnectivityEvent = 'offline' | 'online';

/** Minimal collection seam for the atomic notification claim. */
export type AlertNotificationCollection = {
  findOneAndUpdate(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
  ): Promise<unknown>;
};

/**
 * Only one concurrent telemetry upload may win the right to notify for an
 * alert window. A newly firing alert bypasses the repeat interval, otherwise
 * the previous notification must be at least one repeat interval old.
 */
export function buildNotificationClaimFilter(
  alert: DeviceAlert,
  now: number,
  repeatMs: number,
): Record<string, unknown> {
  return {
    id: alert.id,
    enabled: true,
    $or: [
      { firing: { $ne: true } },
      { lastNotifiedAt: { $exists: false } },
      { lastNotifiedAt: null },
      { lastNotifiedAt: { $lte: new Date(now - repeatMs) } },
    ],
  };
}

export async function claimAlertNotification(
  alerts: AlertNotificationCollection,
  alert: DeviceAlert,
  now: number,
  repeatMs: number,
): Promise<boolean> {
  trackMongoOperation('findOneAndUpdate', ALERTS_COLLECTION);
  const claimed = await alerts.findOneAndUpdate(
    buildNotificationClaimFilter(alert, now, repeatMs),
    { $set: { lastNotifiedAt: new Date(now), updatedAt: new Date(now) } },
  );
  return claimed !== null && claimed !== undefined;
}

/**
 * Anti-spam claim for offline alerts: only one sweep may send the first offline
 * notification for an outage, and repeating notifications only occur when
 * `repeatWhileOffline` is enabled and the repeat interval has elapsed.
 */
export function buildOfflineClaimFilter(
  alert: DeviceAlert,
  now: number,
  repeatMs: number,
): Record<string, unknown> {
  const firstOutageNotification = {
    $or: [
      { offlineNotifiedAt: { $exists: false } },
      { offlineNotifiedAt: null },
    ],
  };

  if (!alert.repeatWhileOffline) {
    return {
      id: alert.id,
      enabled: true,
      ...firstOutageNotification,
    };
  }

  return {
    id: alert.id,
    enabled: true,
    $or: [
      { offlineNotifiedAt: { $exists: false } },
      { offlineNotifiedAt: null },
      { lastNotifiedAt: { $exists: false } },
      { lastNotifiedAt: null },
      { lastNotifiedAt: { $lte: new Date(now - repeatMs) } },
    ],
  };
}

export async function claimOfflineAlertNotification(
  alerts: AlertNotificationCollection,
  alert: DeviceAlert,
  now: Date,
  repeatMs: number,
): Promise<boolean> {
  trackMongoOperation('findOneAndUpdate', ALERTS_COLLECTION);
  const claimed = await alerts.findOneAndUpdate(
    buildOfflineClaimFilter(alert, now.getTime(), repeatMs),
    {
      $set: {
        firing: true,
        offlineNotifiedAt: now,
        lastNotifiedAt: now,
        lastTriggeredAt: now,
        updatedAt: now,
      },
    },
  );
  return claimed !== null && claimed !== undefined;
}

/** A muted alert keeps its firing state but does not deliver notifications. */
export function isAlertMuted(alert: DeviceAlert, now = Date.now()): boolean {
  if (!alert.mutedUntil) return false;
  const mutedUntilMs = new Date(alert.mutedUntil).getTime();
  return Number.isFinite(mutedUntilMs) && mutedUntilMs > now;
}

export function describeAlertConditions(conditions: AlertCondition[], logic: AlertLogic): string {
  return conditions
    .map((condition) => formatAlertCondition(condition, false))
    .join(logic === 'and' ? ' and ' : ' or ');
}

export function describeConnectivityAlert(alert: DeviceAlert): string {
  const threshold = alert.offlineThresholdMinutes ?? DEFAULT_OFFLINE_THRESHOLD_MINUTES;
  const events: string[] = [];
  if (alert.notifyOffline !== false) events.push(`offline > ${threshold}m`);
  if (alert.notifyOnline !== false) events.push('back online');
  return events.length > 0 ? `Device status: ${events.join(' & ')}` : `Device status (${threshold}m)`;
}

export function describeAlert(alert: DeviceAlert): string {
  if (alert.kind === 'connectivity') {
    return describeConnectivityAlert(alert);
  }
  if (alert.query?.trim()) {
    return `SQL: ${alert.query.trim().replace(/\s+/g, ' ')}`;
  }
  return describeAlertConditions(alert.conditions ?? [], alert.logic ?? 'and');
}

/**
 * Evaluates an alert against a single reading. SQL alerts execute their
 * validated standard-only query against that reading and fire when at least
 * one row is returned; legacy alerts evaluate structured conditions.
 */
export function evaluateAlert(
  alert: DeviceAlert,
  device: Pick<DeviceDocument, 'serial' | 'name'>,
  reading: DataPoint,
): boolean {
  if (alert.kind === 'connectivity') {
    return alert.firing;
  }
  if (alert.query?.trim()) {
    const validation = validateAlertSqlQuery(alert.query);
    if (!validation.valid || !validation.normalized) return false;
    try {
      const rows = executeSqlQuery(
        validation.normalized,
        [
          {
            timestamp: reading.timestamp,
            temperature: reading.temperature,
            humidity: reading.humidity,
            airPressure: reading.airPressure,
            serial: device.serial,
            device: device.name?.trim() || `Device ${device.serial}`,
          },
        ],
        { maxRows: 1 },
      );
      return rows.length > 0;
    } catch (err) {
      log.warn({ alertId: alert.id, serial: device.serial, err }, 'SQL alert evaluation failed');
      return false;
    }
  }
  return evaluateAlertConditions(alert.conditions ?? [], alert.logic ?? 'and', reading);
}

function readingSummary(reading: DataPoint): string {
  const parts: string[] = [];
  if (typeof reading.temperature === 'number') parts.push(`Temperature ${reading.temperature.toFixed(1)} °C`);
  if (typeof reading.humidity === 'number') parts.push(`Humidity ${reading.humidity.toFixed(1)} %`);
  if (typeof reading.airPressure === 'number') parts.push(`Pressure ${reading.airPressure.toFixed(0)} hPa`);
  if (reading.metrics) {
    for (const [k, v] of Object.entries(reading.metrics)) {
      if (typeof v === 'number') parts.push(`${k} ${v.toFixed(1)}`);
    }
  }
  return parts.length > 0 ? parts.join(' · ') : 'Partial reading';
}

function buildSmsMessage(
  alert: DeviceAlert,
  device: DeviceDocument,
  reading: DataPoint,
): string {
  const deviceName = device.name?.trim() || `Device ${device.serial}`;
  const metrics: string[] = [];
  if (typeof reading.temperature === 'number') metrics.push(`T:${reading.temperature.toFixed(1)}C`);
  if (typeof reading.humidity === 'number') metrics.push(`H:${reading.humidity.toFixed(0)}%`);
  if (typeof reading.airPressure === 'number') metrics.push(`P:${reading.airPressure.toFixed(0)}hPa`);
  const raw = `Ayphr Alert: ${alert.name} (${deviceName}). ${metrics.join(' ')}`.trim();
  return toGsm7Text(raw).slice(0, 160);
}

function buildConnectivitySmsMessage(
  event: ConnectivityEvent,
  alert: DeviceAlert,
  device: DeviceDocument,
  durationMinutes?: number,
): string {
  const deviceName = device.name?.trim() || `Device ${device.serial}`;
  const durationText = durationMinutes !== undefined ? ` (${durationMinutes}m)` : '';
  const raw = event === 'offline'
    ? `Ayphr Offline: ${deviceName} has not reported${durationText}. Alert: ${alert.name}`
    : `Ayphr Online: ${deviceName} is back online${durationText}. Alert: ${alert.name}`;
  return toGsm7Text(raw).slice(0, 160);
}

function buildConnectivityPayload(
  integration: Integration,
  event: ConnectivityEvent,
  alert: DeviceAlert,
  device: DeviceDocument,
  durationMinutes?: number,
): unknown {
  const deviceName = device.name?.trim() || `Device ${device.serial}`;
  const heading = event === 'offline' ? 'Device offline' : 'Device back online';
  const durationLine = durationMinutes !== undefined
    ? (event === 'offline' ? `Silent for: ${durationMinutes} minute${durationMinutes === 1 ? '' : 's'}` : `Downtime: ${durationMinutes} minute${durationMinutes === 1 ? '' : 's'}`)
    : undefined;
  const message = [
    `${heading}: ${alert.name}`,
    `${deviceName} (#${device.serial})`,
    describeConnectivityAlert(alert),
    ...(durationLine ? [durationLine] : []),
    `Time: ${new Date().toUTCString()}`,
  ].join('\n');

  if (integration.provider === 'slack') {
    return { text: message };
  }
  if (integration.provider === 'discord') {
    return { content: message };
  }
  return {
    event: event === 'offline' ? 'device_offline' : 'device_online',
    alert: {
      id: alert.id,
      name: alert.name,
      kind: 'connectivity',
      offlineThresholdMinutes: alert.offlineThresholdMinutes ?? DEFAULT_OFFLINE_THRESHOLD_MINUTES,
      repeatIntervalMinutes: alert.repeatIntervalMinutes,
    },
    device: {
      serial: device.serial,
      name: device.name,
      lastUploadAt: device.lastUploadAt,
    },
    ...(durationMinutes !== undefined ? { durationMinutes } : {}),
    message,
  };
}

function buildPayload(
  integration: Integration,
  alert: DeviceAlert,
  device: DeviceDocument,
  reading: DataPoint,
): unknown {
  const deviceName = device.name?.trim() || `Device ${device.serial}`;
  const summary = describeAlert(alert);
  const message = [
    `Alert: ${alert.name}`,
    `${deviceName} (#${device.serial})`,
    summary,
    `Current reading: ${readingSummary(reading)}`,
    `Triggered: ${new Date().toUTCString()}`,
  ].join('\n');

  if (integration.provider === 'slack') {
    return { text: message };
  }

  if (integration.provider === 'discord') {
    return { content: message };
  }

  return {
    event: 'device_alert',
    alert: {
      id: alert.id,
      name: alert.name,
      ...(alert.query
        ? { query: alert.query }
        : {
          ...(alert.logic ? { logic: alert.logic } : {}),
          ...(alert.conditions ? { conditions: alert.conditions } : {}),
        }),
      repeatIntervalMinutes: alert.repeatIntervalMinutes,
    },
    device: {
      serial: device.serial,
      name: device.name,
    },
    reading,
    message,
  };
}

type DeliveryResult = Omit<AlertTestResult, 'integrationId'>;

async function deliverSms(
  integration: Integration,
  alert: DeviceAlert,
  device: DeviceDocument,
  message: string,
  team: Team | null,
  customRefPrefix = '',
): Promise<DeliveryResult> {
  if (!teamSupportsSmsAlerting(team)) {
    return { ok: false, error: 'SMS alerting requires a Pro or Business plan' };
  }
  if (!integration.smsVerified || !integration.phoneNumber) {
    return { ok: false, error: 'SMS phone number is not verified' };
  }
  const parts = Math.max(1, countSmsParts(message));
  const limit = getTeamSmsLimit(team);
  const claim = await claimSmsQuota(integration.teamId, limit, parts);
  if (!claim.ok) {
    log.warn(
      { integrationId: integration.id, alertId: alert.id, teamId: integration.teamId, used: claim.used, limit },
      'SMS monthly quota reached',
    );
    return { ok: false, error: 'Monthly SMS alert limit reached' };
  }

  const smsResult = await sendSms({
    to: integration.phoneNumber,
    message,
    customRef: `${customRefPrefix}${alert.id}:${device.serial}`,
  });
  if (!smsResult.ok) {
    await refundSmsQuota(integration.teamId, parts, claim.periodKey);
    log.warn(
      { integrationId: integration.id, alertId: alert.id, error: smsResult.error, status: smsResult.status },
      'alert SMS delivery failed',
    );
    return { ok: false, error: smsResult.error, ...(smsResult.status !== undefined ? { status: smsResult.status } : {}) };
  }
  return { ok: true, status: smsResult.status };
}

async function sendToIntegration(
  integration: Integration,
  alert: DeviceAlert,
  device: DeviceDocument,
  reading: DataPoint,
  team: Team | null = null,
): Promise<DeliveryResult> {
  if (integration.provider === 'sms') {
    return deliverSms(integration, alert, device, buildSmsMessage(alert, device, reading), team);
  }

  if (!integration.webhookUrl) {
    return { ok: false, error: 'missing webhook url' };
  }

  const result = await postToPinnedWebhook(integration.webhookUrl, JSON.stringify(buildPayload(integration, alert, device, reading)), {
    timeoutMs: WEBHOOK_TIMEOUT_MS,
    headers: { 'Content-Type': 'application/json' },
  });

  if (!result.ok) {
    log.warn(
      { integrationId: integration.id, alertId: alert.id, reason: result.reason, status: result.status },
      'alert webhook delivery rejected or failed',
    );
    return { ok: false, error: result.reason, ...(result.status !== undefined ? { status: result.status } : {}) };
  }
  return { ok: true, status: result.status };
}

async function sendConnectivityToIntegration(
  integration: Integration,
  event: ConnectivityEvent,
  alert: DeviceAlert,
  device: DeviceDocument,
  durationMinutes: number | undefined,
  team: Team | null = null,
): Promise<DeliveryResult> {
  if (integration.provider === 'sms') {
    return deliverSms(
      integration,
      alert,
      device,
      buildConnectivitySmsMessage(event, alert, device, durationMinutes),
      team,
      `${event}:`,
    );
  }

  if (!integration.webhookUrl) {
    return { ok: false, error: 'missing webhook url' };
  }

  const result = await postToPinnedWebhook(
    integration.webhookUrl,
    JSON.stringify(buildConnectivityPayload(integration, event, alert, device, durationMinutes)),
    {
      timeoutMs: WEBHOOK_TIMEOUT_MS,
      headers: { 'Content-Type': 'application/json' },
    },
  );

  if (!result.ok) {
    log.warn(
      { integrationId: integration.id, alertId: alert.id, event, reason: result.reason, status: result.status },
      'connectivity alert webhook delivery rejected or failed',
    );
    return { ok: false, error: result.reason, ...(result.status !== undefined ? { status: result.status } : {}) };
  }
  return { ok: true, status: result.status };
}

/**
 * Sends the exact payload a real alert would send to each enabled integration
 * configured on the alert, without changing any alert state.
 */
export async function sendTestAlert(
  alert: DeviceAlert,
  device: DeviceDocument,
  reading: DataPoint | null,
  integrations: Integration[],
): Promise<AlertTestResult[]> {
  const team = await getTeamById(device.teamId);
  const enabledById = new Map(
    integrations.filter((integration) => integration.enabled).map((integration) => [integration.id, integration]),
  );
  const targets = alert.integrationIds
    .map((id) => enabledById.get(id))
    .filter((integration): integration is Integration => Boolean(integration));

  if (alert.kind === 'connectivity') {
    const threshold = alert.offlineThresholdMinutes ?? DEFAULT_OFFLINE_THRESHOLD_MINUTES;
    return Promise.all(
      targets.map(async (integration) => ({
        integrationId: integration.id,
        ...(await sendConnectivityToIntegration(integration, 'offline', alert, device, threshold, team)),
      })),
    );
  }

  if (!reading) return [];

  return Promise.all(
    targets.map(async (integration) => ({
      integrationId: integration.id,
      ...(await sendToIntegration(integration, alert, device, reading, team)),
    })),
  );
}

/**
 * Evaluates every enabled alert for a device against its newest uploaded
 * reading. Connectivity alerts recover on upload; SQL/legacy alerts evaluate
 * the newest reading immediately.
 */
export async function evaluateAlertsForDevice(
  device: DeviceDocument,
  points: DataPoint[],
): Promise<void> {
  if (points.length === 0) return;
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return;

  const latest = points.reduce((current, point) =>
    new Date(point.timestamp).getTime() > new Date(current.timestamp).getTime() ? point : current,
  );

  const alerts = await getAlertsForSerial(device.serial, device.teamId);
  if (alerts.length === 0) return;

  // A downgraded team may still have stale alerts; never deliver webhooks/SMS for them.
  const team = await getTeamById(device.teamId);
  if (!teamSupportsAlertsAndWebhooks(team)) return;

  const needsIntegrations = alerts.some((alert) => alert.enabled && alert.integrationIds.length > 0);
  const integrations = needsIntegrations ? await getIntegrationsForTeamId(device.teamId) : [];
  const integrationsById = new Map(integrations.map((integration) => [integration.id, integration]));

  const now = Date.now();

  await Promise.all(
    alerts.map(async (alert) => {
      if (alert.kind === 'connectivity') {
        if (!alert.enabled) {
          if (alert.firing || alert.offlineSince || alert.offlineNotifiedAt) {
            await updateAlert(alert.id, {
              firing: false,
              offlineSince: null,
              offlineNotifiedAt: null,
            });
            publishDataUpdateToScope(device.teamId, 'alerts', device.serial);
          }
          return;
        }

        const hadOutage = Boolean(alert.firing || alert.offlineSince || alert.offlineNotifiedAt);
        if (!hadOutage) return;

        // Atomically clear outage state so concurrent uploads never double-send recovery.
        const alertsCollection = await getCollection('alerts');
        trackMongoOperation('findOneAndUpdate', ALERTS_COLLECTION);
        const cleared = await alertsCollection.findOneAndUpdate(
          {
            id: alert.id,
            $or: [
              { firing: true },
              { offlineSince: { $ne: null } },
              { offlineNotifiedAt: { $ne: null } },
            ],
          },
          {
            $set: {
              firing: false,
              offlineSince: null,
              offlineNotifiedAt: null,
              lastRecoveredAt: new Date(now),
              updatedAt: new Date(now),
            },
          },
        );
        if (!cleared) return;

        publishDataUpdateToScope(device.teamId, 'alerts', device.serial);

        // Anti-spam: when offline alerts are enabled, only send "back online" if an
        // offline notification was actually sent. For online-only alerts, trigger
        // once the device genuinely crossed the offline threshold.
        const hadOfflineTrigger = alert.notifyOffline === false
          ? Boolean(alert.offlineSince)
          : Boolean(alert.offlineNotifiedAt);
        const shouldNotifyOnline = alert.notifyOnline !== false && hadOfflineTrigger;
        if (!shouldNotifyOnline || isAlertMuted(alert, now)) return;

        const targets = alert.integrationIds
          .map((id) => integrationsById.get(id))
          .filter((integration): integration is Integration => Boolean(integration?.enabled));
        if (targets.length === 0) return;

        const offlineStartMs = alert.offlineSince ? new Date(alert.offlineSince).getTime() : undefined;
        const durationMinutes = offlineStartMs && Number.isFinite(offlineStartMs)
          ? Math.max(1, Math.round((now - offlineStartMs) / 60_000))
          : undefined;

        await Promise.all(
          targets.map((integration) =>
            sendConnectivityToIntegration(integration, 'online', alert, device, durationMinutes, team),
          ),
        );
        return;
      }

      if (!alert.enabled) {
        if (alert.firing) {
          await updateAlert(alert.id, { firing: false });
          publishDataUpdateToScope(device.teamId, 'alerts', device.serial);
        }
        return;
      }

      const firing = evaluateAlert(alert, device, latest);
      const wasFiring = alert.firing;
      const muted = isAlertMuted(alert, now);
      const lastNotifiedAt = alert.lastNotifiedAt ? new Date(alert.lastNotifiedAt).getTime() : 0;
      const repeatMs = Math.max(1, alert.repeatIntervalMinutes) * 60_000;

      const targets = alert.integrationIds
        .map((id) => integrationsById.get(id))
        .filter((integration): integration is Integration => Boolean(integration?.enabled));

      const due = firing
        && !muted
        && targets.length > 0
        && (!wasFiring || !lastNotifiedAt || now - lastNotifiedAt >= repeatMs);

      let claimed = false;
      if (due) {
        const alertsCollection = await getCollection('alerts') as unknown as AlertNotificationCollection;
        claimed = await claimAlertNotification(alertsCollection, alert, now, repeatMs);
      }

      const updates: Partial<DeviceAlert> = {};
      if (firing !== wasFiring) updates.firing = firing;
      if (firing && !wasFiring) updates.lastTriggeredAt = new Date(now);
      if (Object.keys(updates).length > 0) {
        await updateAlert(alert.id, updates);
        publishDataUpdateToScope(device.teamId, 'alerts', device.serial);
      }

      if (!claimed) return;

      await Promise.all(
        targets.map((integration) => sendToIntegration(integration, alert, device, latest, team)),
      );
    }),
  );
}

/**
 * Periodically checks all enabled connectivity alerts and fires offline
 * notifications when a device has not reported within its configured threshold.
 */
export async function evaluateConnectivityAlerts(now: Date = new Date()): Promise<void> {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return;

  const alerts = await getEnabledConnectivityAlerts();
  if (alerts.length === 0) return;

  const nowMs = now.getTime();
  const teamCache = new Map<string, Team | null>();
  const integrationsCache = new Map<string, Map<string, Integration>>();

  const getTeamCached = async (teamId: string): Promise<Team | null> => {
    if (teamCache.has(teamId)) return teamCache.get(teamId) ?? null;
    const team = await getTeamById(teamId);
    teamCache.set(teamId, team);
    return team;
  };

  const getIntegrationsCached = async (teamId: string): Promise<Map<string, Integration>> => {
    const existing = integrationsCache.get(teamId);
    if (existing) return existing;
    const list = await getIntegrationsForTeamId(teamId);
    const map = new Map(list.map((integration) => [integration.id, integration]));
    integrationsCache.set(teamId, map);
    return map;
  };

  await Promise.all(
    alerts.map(async (alert) => {
      try {
        const team = await getTeamCached(alert.teamId);
        if (!teamSupportsAlertsAndWebhooks(team)) return;

        const device = await getDeviceBySerial(alert.serial);
        if (!device || device.teamId !== alert.teamId) return;
        // Never fire offline alerts for devices that have never uploaded telemetry.
        if (!device.lastUploadAt) return;

        const lastUploadMs = new Date(device.lastUploadAt).getTime();
        if (!Number.isFinite(lastUploadMs)) return;

        const thresholdMinutes = Math.max(1, alert.offlineThresholdMinutes ?? DEFAULT_OFFLINE_THRESHOLD_MINUTES);
        const elapsedMs = nowMs - lastUploadMs;
        if (elapsedMs < thresholdMinutes * 60_000) return;

        const elapsedMinutes = Math.max(thresholdMinutes, Math.floor(elapsedMs / 60_000));
        const offlineSince = alert.offlineSince ? new Date(alert.offlineSince) : new Date(lastUploadMs);

        if (!alert.firing || !alert.offlineSince) {
          await updateAlert(alert.id, { firing: true, offlineSince });
          publishDataUpdateToScope(alert.teamId, 'alerts', alert.serial);
        }

        if (alert.notifyOffline === false || isAlertMuted(alert, nowMs)) return;

        const integrationsById = await getIntegrationsCached(alert.teamId);
        const targets = alert.integrationIds
          .map((id) => integrationsById.get(id))
          .filter((integration): integration is Integration => Boolean(integration?.enabled));
        if (targets.length === 0) return;

        const repeatMs = Math.max(1, alert.repeatIntervalMinutes) * 60_000;
        const alertsCollection = await getCollection('alerts') as unknown as AlertNotificationCollection;
        const claimed = await claimOfflineAlertNotification(alertsCollection, alert, now, repeatMs);
        if (!claimed) return;

        publishDataUpdateToScope(alert.teamId, 'alerts', alert.serial);

        await Promise.all(
          targets.map((integration) =>
            sendConnectivityToIntegration(integration, 'offline', alert, device, elapsedMinutes, team),
          ),
        );
      } catch (error) {
        log.warn({ error, alertId: alert.id, serial: alert.serial }, 'failed to evaluate connectivity alert');
      }
    }),
  );
}
