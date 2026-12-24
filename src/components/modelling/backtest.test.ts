import { describe, expect, test } from 'bun:test';
import type { DataPoint } from '@common';
import { runWalkForwardBacktest } from './backtest';

function generateDiurnalSeries(count: number, stepMinutes = 10): DataPoint[] {
  const start = Date.UTC(2026, 0, 1, 0, 0, 0);
  const points: DataPoint[] = [];
  for (let i = 0; i < count; i += 1) {
    const tMin = i * stepMinutes;
    const phase = (2 * Math.PI * tMin) / 1440;
    points.push({
      timestamp: new Date(start + tMin * 60_000),
      temperature: 20 + 4 * Math.sin(phase),
      humidity: 55 - 10 * Math.sin(phase),
      airPressure: 1013 + 1.5 * Math.cos(phase),
    });
  }
  return points;
}

describe('runWalkForwardBacktest', () => {
  test('returns null when history is too short', async () => {
    const series = generateDiurnalSeries(10, 10);
    const result = await runWalkForwardBacktest(series, {
      metric: 'temperature',
      horizonMinutes: 60,
      windowCount: 3,
    });
    expect(result).toBeNull();
  });

  test('computes error metrics and uncertainty coverage across windows', async () => {
    const series = generateDiurnalSeries(180, 10); // 30 hours
    const result = await runWalkForwardBacktest(series, {
      metric: 'temperature',
      horizonMinutes: 120,
      windowCount: 3,
    });

    expect(result).not.toBeNull();
    expect(result!.windowsRun).toBe(3);
    expect(result!.matchedSamples).toBeGreaterThan(0);
    expect(Number.isFinite(result!.mae)).toBe(true);
    expect(Number.isFinite(result!.rmse)).toBe(true);
    expect(Number.isFinite(result!.bias)).toBe(true);
    expect(result!.rmse).toBeGreaterThanOrEqual(result!.mae - 1e-9);
    expect(result!.withinOneSigmaPct).toBeGreaterThanOrEqual(0);
    expect(result!.withinOneSigmaPct).toBeLessThanOrEqual(100);
    expect(result!.withinTwoSigmaPct).toBeGreaterThanOrEqual(result!.withinOneSigmaPct);
  });
});
