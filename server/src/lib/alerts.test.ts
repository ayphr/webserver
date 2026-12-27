import { describe, expect, test } from 'bun:test';
import { resolveCreditBalance, TRIAL_TEAM_CREDITS_CAP, type DeviceAlert } from '@common';
import { buildOfflineClaimFilter, describeConnectivityAlert, isAlertMuted } from './alerts';

describe('alert mute state', () => {
  const now = Date.parse('2026-01-02T00:00:00.000Z');
  const alert = (mutedUntil?: Date | null) => ({
    id: 'alert-1',
    serial: 42,
    teamId: 'team-1',
    name: 'High temperature',
    enabled: true,
    logic: 'and',
    conditions: [],
    integrationIds: [],
    repeatIntervalMinutes: 5,
    firing: true,
    mutedUntil,
    createdAt: new Date(now),
    updatedAt: new Date(now),
  }) as DeviceAlert;

  test('suppresses delivery only while mutedUntil is in the future', () => {
    expect(isAlertMuted(alert(new Date(now + 60_000)), now)).toBe(true);
    expect(isAlertMuted(alert(new Date(now - 60_000)), now)).toBe(false);
    expect(isAlertMuted(alert(null), now)).toBe(false);
    expect(isAlertMuted(alert(), now)).toBe(false);
  });

  test('uses the current time by default', () => {
    expect(isAlertMuted(alert(new Date(Date.now() + 60_000)))).toBe(true);
    expect(isAlertMuted(alert(new Date(Date.now() - 60_000)))).toBe(false);
  });
});

describe('connectivity alert helpers', () => {
  const now = Date.parse('2026-01-02T00:00:00.000Z');
  const baseAlert: DeviceAlert = {
    id: 'conn-1',
    serial: 42,
    teamId: 'team-1',
    name: 'Warehouse offline',
    enabled: true,
    kind: 'connectivity',
    offlineThresholdMinutes: 15,
    notifyOffline: true,
    notifyOnline: true,
    repeatWhileOffline: false,
    integrationIds: ['int-1'],
    repeatIntervalMinutes: 30,
    firing: false,
    createdAt: new Date(now),
    updatedAt: new Date(now),
  };

  test('describes offline and recovery behavior', () => {
    expect(describeConnectivityAlert(baseAlert)).toBe('Device status: offline > 15m & back online');
    expect(describeConnectivityAlert({ ...baseAlert, notifyOnline: false })).toBe('Device status: offline > 15m');
    expect(describeConnectivityAlert({ ...baseAlert, notifyOffline: false })).toBe('Device status: back online');
  });

  test('claims once per outage when repeatWhileOffline is false', () => {
    const filter = buildOfflineClaimFilter(baseAlert, now, 30 * 60_000);
    expect(filter).toEqual({
      id: 'conn-1',
      enabled: true,
      $or: [
        { offlineNotifiedAt: { $exists: false } },
        { offlineNotifiedAt: null },
      ],
    });
  });

  test('allows repeat after interval when repeatWhileOffline is true', () => {
    const filter = buildOfflineClaimFilter({ ...baseAlert, repeatWhileOffline: true }, now, 30 * 60_000);
    expect(filter.$or).toContainEqual({ lastNotifiedAt: { $lte: new Date(now - 30 * 60_000) } });
  });

  test('resolveCreditBalance respects monthlyAllowanceOverride for free trials', () => {
    const balance = resolveCreditBalance('business', {
      periodStart: new Date(now),
      monthlyUsed: 15,
      additional: 0,
      onHold: 0,
    }, new Date(now), 1, { monthlyAllowanceOverride: TRIAL_TEAM_CREDITS_CAP });

    expect(balance.monthlyAllowance).toBe(40);
    expect(balance.monthlyUsed).toBe(15);
    expect(balance.monthlyRemaining).toBe(25);
  });
});
