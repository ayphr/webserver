import { describe, expect, test } from 'bun:test';
import type { TeamMonthlyRollup } from '@common';
import {
  isTeamStatsPeriod,
  mergeMetricAccumulators,
  mergeMonthlyRollups,
  normalizeTimezone,
} from './teamStats';

describe('teamStats helpers', () => {
  test('normalizeTimezone validates IANA zones and falls back to UTC', () => {
    expect(normalizeTimezone('Australia/Sydney')).toBe('Australia/Sydney');
    expect(normalizeTimezone('Invalid/Zone')).toBe('UTC');
    expect(normalizeTimezone('')).toBe('UTC');
  });

  test('isTeamStatsPeriod accepts only supported periods', () => {
    expect(isTeamStatsPeriod('30d')).toBe(true);
    expect(isTeamStatsPeriod('90d')).toBe(true);
    expect(isTeamStatsPeriod('year')).toBe(true);
    expect(isTeamStatsPeriod('all')).toBe(true);
    expect(isTeamStatsPeriod('7d')).toBe(false);
  });

  test('mergeMetricAccumulators keeps global min/max and sums counts', () => {
    const a = {
      min: { value: 12.1, timestamp: '2026-01-10T05:00:00.000Z', deviceSerial: 101, deviceName: 'Porch' },
      max: { value: 31.4, timestamp: '2026-01-20T05:00:00.000Z', deviceSerial: 101, deviceName: 'Porch' },
      sum: 200,
      count: 10,
    };
    const b = {
      min: { value: 8.5, timestamp: '2026-07-02T20:00:00.000Z', deviceSerial: 102, deviceName: 'Yard' },
      max: { value: 24.0, timestamp: '2026-07-15T03:00:00.000Z', deviceSerial: 102, deviceName: 'Yard' },
      sum: 150,
      count: 10,
    };

    const merged = mergeMetricAccumulators(a, b);
    expect(merged.min?.value).toBe(8.5);
    expect(merged.min?.deviceSerial).toBe(102);
    expect(merged.max?.value).toBe(31.4);
    expect(merged.max?.deviceSerial).toBe(101);
    expect(merged.sum).toBe(350);
    expect(merged.count).toBe(20);
  });

  test('mergeMonthlyRollups combines multiple months, finds warmest/coolest month, top device, and top location', () => {
    const jan: TeamMonthlyRollup = {
      teamId: 'team-1',
      year: 2026,
      month: 1,
      timezone: 'Australia/Sydney',
      totalPoints: 300,
      activeDays: 30,
      busiestDay: { date: '2026-01-14', count: 25 },
      temperature: {
        min: { value: 18, timestamp: '2026-01-03T18:00:00.000Z', deviceSerial: 101, deviceName: 'Patio' },
        max: { value: 38.2, timestamp: '2026-01-14T04:00:00.000Z', deviceSerial: 101, deviceName: 'Patio' },
        sum: 7800,
        count: 300,
      },
      humidity: {
        min: { value: 32, timestamp: '2026-01-14T05:00:00.000Z', deviceSerial: 101 },
        max: { value: 88, timestamp: '2026-01-20T19:00:00.000Z', deviceSerial: 102 },
        sum: 18000,
        count: 300,
      },
      airPressure: {
        min: { value: 998.4, timestamp: '2026-01-18T11:00:00.000Z', deviceSerial: 101 },
        max: { value: 1021.2, timestamp: '2026-01-05T22:00:00.000Z', deviceSerial: 102 },
        sum: 303000,
        count: 300,
      },
      devices: [
        { serial: 101, name: 'Patio', locationId: 'loc-1', locationName: 'Home', count: 200, tempSum: 5400, tempCount: 200 },
        { serial: 102, name: 'Roof', locationId: 'loc-2', locationName: 'Shed', count: 100, tempSum: 2400, tempCount: 100 },
      ],
      creditsSpent: 120,
      firstAt: '2026-01-01T00:00:00.000Z',
      lastAt: '2026-01-31T23:55:00.000Z',
      updatedAt: new Date('2026-01-31T23:59:00.000Z'),
    };

    const jul: TeamMonthlyRollup = {
      teamId: 'team-1',
      year: 2026,
      month: 7,
      timezone: 'Australia/Sydney',
      totalPoints: 200,
      activeDays: 20,
      busiestDay: { date: '2026-07-09', count: 40 },
      temperature: {
        min: { value: 6.4, timestamp: '2026-07-09T19:00:00.000Z', deviceSerial: 102, deviceName: 'Roof' },
        max: { value: 21.1, timestamp: '2026-07-22T03:00:00.000Z', deviceSerial: 101, deviceName: 'Patio' },
        sum: 2800,
        count: 200,
      },
      humidity: {
        min: { value: 40, timestamp: '2026-07-11T04:00:00.000Z', deviceSerial: 102 },
        max: { value: 94, timestamp: '2026-07-09T18:00:00.000Z', deviceSerial: 102 },
        sum: 13000,
        count: 200,
      },
      airPressure: {
        min: { value: 1004, timestamp: '2026-07-02T02:00:00.000Z', deviceSerial: 101 },
        max: { value: 1031.5, timestamp: '2026-07-15T22:00:00.000Z', deviceSerial: 101 },
        sum: 204000,
        count: 200,
      },
      devices: [
        { serial: 101, name: 'Patio', locationId: 'loc-1', locationName: 'Home', count: 150, tempSum: 2100, tempCount: 150 },
        { serial: 102, name: 'Roof', locationId: 'loc-2', locationName: 'Shed', count: 50, tempSum: 700, tempCount: 50 },
      ],
      creditsSpent: 85,
      firstAt: '2026-07-01T00:00:00.000Z',
      lastAt: '2026-07-31T23:55:00.000Z',
      updatedAt: new Date('2026-07-31T23:59:00.000Z'),
    };

    const devices = [
      {
        serial: 101,
        name: 'Patio',
        locationId: 'loc-1',
        locationName: 'Home',
        registeredAt: new Date('2025-11-01T00:00:00.000Z'),
      },
      {
        serial: 102,
        name: 'Roof',
        locationId: 'loc-2',
        locationName: 'Shed',
        registeredAt: new Date('2025-05-01T00:00:00.000Z'),
      },
    ];

    const merged = mergeMonthlyRollups([jan, jul], devices);

    expect(merged.totalDataPoints).toBe(500);
    expect(merged.activeDays).toBe(50);
    expect(merged.avgPerDay).toBe(10);
    expect(merged.busiestDay).toEqual({ date: '2026-07-09', count: 40 });
    expect(merged.metrics.temperature.max?.value).toBe(38.2);
    expect(merged.metrics.temperature.min?.value).toBe(6.4);
    expect(merged.metrics.temperature.average).toBeCloseTo(21.2, 1);
    expect(merged.metrics.humidity.max?.value).toBe(94);
    expect(merged.metrics.airPressure.max?.value).toBe(1031.5);
    expect(merged.topDevice?.serial).toBe(101);
    expect(merged.topDevice?.sharePct).toBe(70);
    expect(merged.longestRunningDevice?.serial).toBe(102);
    expect(merged.topLocation?.id).toBe('loc-1');
    expect(merged.warmestMonth?.month).toBe('2026-01');
    expect(merged.coolestMonth?.month).toBe('2026-07');
    expect(merged.creditsSpent).toBe(205);
    expect(merged.monthsCovered).toEqual(['2026-01', '2026-07']);
  });
});
