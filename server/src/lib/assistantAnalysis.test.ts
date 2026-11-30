import { describe, expect, it } from 'bun:test';
import {
  addMetricChanges,
  assertDeviceInScope,
  compareMetricSummaries,
  findMetricAnomalies,
  findReportingGaps,
  resolveAssistantWindow,
  selectAssistantDevice,
  windowHours,
} from './assistantAnalysis';

const devices = [
  { serial: 1, name: 'Kitchen' },
  { serial: 2, name: 'Garage' },
];
const metrics = (value: number) => ({
  temperature: { min: value, max: value, average: value, first: value, last: value },
  humidity: { min: 50, max: 50, average: 50, first: 50, last: 50 },
  airPressure: { min: 1013, max: 1013, average: 1013, first: 1013, last: 1013 },
});
const summary = (value: number) => ({ count: 1, first: null, last: null, metrics: metrics(value) });

describe('assistant analysis helpers', () => {
  it('never silently picks a device when several devices exist', () => {
    expect(selectAssistantDevice(devices, 'Garage').serial).toBe(2);
    expect(() => selectAssistantDevice(devices)).toThrow('Kitchen, Garage');
    expect(() => selectAssistantDevice([])).toThrow('No devices');
    expect(() => assertDeviceInScope({ teamId: 'other' }, 'mine')).toThrow('outside your team scope');
    expect(assertDeviceInScope({ teamId: 'mine', serial: 1 }, 'mine').serial).toBe(1);
  });

  it('resolves both explicit bounds, a from-only window, a to-only window, and all time', () => {
    const input = (extra: Record<string, unknown>) =>
      ({ period: '24h', hours: 24, ...extra }) as Parameters<typeof resolveAssistantWindow>[0];
    const now = Date.parse('2026-11-30T12:00:00Z');
    const both = resolveAssistantWindow(input({
      from: '2026-11-01T00:00:00Z', to: '2026-11-02T00:00:00Z',
    }), now);
    expect(both.since?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(both.until?.toISOString()).toBe('2026-11-02T00:00:00.000Z');
    expect(resolveAssistantWindow(input({ from: '2026-11-29T00:00:00Z' }), now).until?.toISOString())
      .toBe('2026-11-30T12:00:00.000Z');
    expect(resolveAssistantWindow(input({
      period: '7d', to: '2026-11-30T00:00:00Z',
    }), now).since?.toISOString()).toBe('2026-11-23T00:00:00.000Z');
    expect(resolveAssistantWindow(input({ period: 'all' }), now).since).toBeUndefined();
  });

  it('reports window length only when both bounds are known', () => {
    const since = new Date('2026-11-01T00:00:00Z');
    const until = new Date('2026-11-01T00:30:00Z');
    expect(windowHours({ since, until })).toBe(0.5);
    expect(windowHours({ since })).toBeUndefined();
    expect(windowHours({})).toBeUndefined();
  });

  it('adds absolute and percent change with null for a zero baseline', () => {
    expect(addMetricChanges(summary(20)).changes.temperature).toEqual({ change: 0, changePercent: 0 });
    const zero = summary(0);
    expect(addMetricChanges(zero).changes.temperature?.changePercent).toBeNull();
  });

  it('compares two devices as A minus B with percent relative to B', () => {
    const result = compareMetricSummaries(summary(20), summary(10));
    expect(result.temperature).toMatchObject({
      average: { difference: 10, differencePercent: 100 },
      last: { difference: 10, differencePercent: 100 },
    });
    const broken = {
      ...summary(20),
      metrics: {
        ...metrics(20),
        temperature: { ...metrics(20).temperature, average: undefined },
      },
    } as unknown as Parameters<typeof compareMetricSummaries>[0];
    expect(compareMetricSummaries(broken, summary(10)).temperature?.average).toBeNull();
  });

  it('flags a rolling anomaly but rejects short or flat history', () => {
    const points = Array.from({ length: 31 }, (_, index) => ({
      timestamp: new Date(Date.UTC(2026, 10, 30, 0, index)),
      temperature: 20 + (index % 2), humidity: 50, airPressure: 1013,
    }));
    points[30] = { ...points[30]!, temperature: 40 };
    expect(findMetricAnomalies(points)).toContainEqual({
      timestamp: points[30]!.timestamp.toISOString(), metric: 'temperature', value: 40, score: expect.any(Number),
    });
    expect(findMetricAnomalies(points.slice(0, 10))).toEqual([]);
    expect(findMetricAnomalies(points.map((point) => ({ ...point, temperature: 20 })))).toEqual([]);
  });

  it('reports gaps and coverage from first to last reading', () => {
    const points = [
      { timestamp: new Date('2026-11-30T00:00:00Z'), temperature: 20, humidity: 50, airPressure: 1013 },
      { timestamp: new Date('2026-11-30T00:30:00Z'), temperature: 20, humidity: 50, airPressure: 1013 },
    ];
    const result = findReportingGaps(points, 15);
    expect(result.gaps).toHaveLength(1);
    expect(result.longestGapMs).toBe(30 * 60 * 1000);
    expect(result.coveragePercent).toBe(0);
    expect(findReportingGaps([], 15)).toEqual({ gaps: [], longestGapMs: 0, coveragePercent: 0 });
  });
});
