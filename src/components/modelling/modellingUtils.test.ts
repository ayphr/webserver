import { describe, expect, test } from 'bun:test';
import type { DataPoint, ForecastOutput, ReconstructedForecast } from '@common';
import {
  MAX_HORIZON_MINUTES,
  MIN_HORIZON_MINUTES,
  ZERO_OFFSETS,
  applyOffsetsToHistory,
  computeAccuracyStats,
  convertMetricDelta,
  convertMetricValue,
  evaluateThresholds,
  formatHorizon,
  formatMetricUnit,
  isTempMetric,
  normalCdf,
  parseHorizonInput,
  type SavedForecastRun,
} from './modellingUtils';

function makePoint(overrides: Partial<ReconstructedForecast> = {}): ReconstructedForecast {
  return {
    temperature: 20,
    humidity: 50,
    pressure: 1013.25,
    dewPoint: 9.3,
    wetBulb: 13.8,
    vapourPressureDeficit: 1.17,
    mixingRatio: 0.0073,
    absoluteHumidity: 8.65,
    enthalpy: 38.6,
    moistAirDensity: 1.2,
    saturationVapourPressure: 23.37,
    actualVapourPressure: 11.68,
    ...overrides,
  };
}

function makeOutput(points: Array<{ ts: number; point: Partial<ReconstructedForecast>; std?: Partial<ReconstructedForecast> }>): ForecastOutput {
  const anchorTimestamp = points[0]?.ts ?? 0;
  return {
    generatedAt: anchorTimestamp,
    anchorTimestamp,
    horizons: points.map((p) => ({
      horizonSeconds: Math.max(0, Math.round((p.ts - anchorTimestamp) / 1000)),
      targetTimestamp: p.ts,
      point: makePoint(p.point),
      uncertainty: makePoint({
        temperature: 1,
        humidity: 2,
        pressure: 1,
        ...p.std,
      }),
    })),
    activeRegime: {
      topAlgorithms: ['M01'],
      algorithmWeights: [{ id: 'M01', mean: 1, std: 0 }],
    },
  } as unknown as ForecastOutput;
}

describe('parseHorizonInput / formatHorizon', () => {
  test('parses minutes, hours, days, and decimals', () => {
    expect(parseHorizonInput('30')).toBe(30);
    expect(parseHorizonInput('90m')).toBe(90);
    expect(parseHorizonInput('2h')).toBe(120);
    expect(parseHorizonInput('1.5d')).toBe(2160);
    expect(parseHorizonInput('48 hours')).toBe(2880);
    expect(parseHorizonInput(`${MIN_HORIZON_MINUTES}min`)).toBe(MIN_HORIZON_MINUTES);
    expect(parseHorizonInput(`${MAX_HORIZON_MINUTES}m`)).toBe(MAX_HORIZON_MINUTES);
  });

  test('rejects invalid or out-of-range horizons', () => {
    expect(parseHorizonInput('')).toBeNull();
    expect(parseHorizonInput('0h')).toBeNull();
    expect(parseHorizonInput('-1h')).toBeNull();
    expect(parseHorizonInput('10m')).toBeNull();
    expect(parseHorizonInput('30d')).toBeNull();
    expect(parseHorizonInput('2w')).toBeNull();
  });

  test('formats minutes cleanly', () => {
    expect(formatHorizon(45)).toBe('45m');
    expect(formatHorizon(120)).toBe('2h');
    expect(formatHorizon(90)).toBe('1.5h');
    expect(formatHorizon(1440)).toBe('1d');
    expect(formatHorizon(2160)).toBe('36h');
  });
});

describe('metric conversion helpers', () => {
  test('identifies temperature metrics and formats units', () => {
    expect(isTempMetric('temperature')).toBe(true);
    expect(isTempMetric('dewPoint')).toBe(true);
    expect(isTempMetric('wetBulb')).toBe(true);
    expect(isTempMetric('humidity')).toBe(false);

    expect(formatMetricUnit('temperature', 'celsius')).toBe('°C');
    expect(formatMetricUnit('temperature', 'fahrenheit')).toBe('°F');
    expect(formatMetricUnit('humidity', 'fahrenheit')).toBe('%');
  });

  test('converts values and deltas for °F while leaving non-temp metrics unchanged', () => {
    expect(convertMetricValue('temperature', 0, 'fahrenheit')).toBeCloseTo(32, 5);
    expect(convertMetricValue('temperature', 100, 'fahrenheit')).toBeCloseTo(212, 5);
    expect(convertMetricDelta('temperature', 10, 'fahrenheit')).toBeCloseTo(18, 5);
    expect(convertMetricValue('humidity', 55, 'fahrenheit')).toBe(55);
    expect(convertMetricDelta('pressure', 5, 'fahrenheit')).toBe(5);
  });
});

describe('applyOffsetsToHistory', () => {
  const base: DataPoint[] = [
    { timestamp: new Date('2026-01-01T00:00:00Z'), temperature: 20, humidity: 50, airPressure: 1013 },
  ];

  test('returns original array reference when all offsets are zero', () => {
    expect(applyOffsetsToHistory(base, ZERO_OFFSETS, 'psychrometric')).toBe(base);
    expect(applyOffsetsToHistory(base, ZERO_OFFSETS, 'bias')).toBe(base);
  });

  test('applies additive clamped offsets in bias mode', () => {
    const out = applyOffsetsToHistory(base, { temperatureC: 5, humidityPct: 80, pressureHpa: -2000 }, 'bias');
    expect(out[0]!.temperature).toBe(25);
    expect(out[0]!.humidity).toBe(100);
    expect(out[0]!.airPressure).toBe(100);
  });

  test('reduces relative humidity when warming air in psychrometric mode', () => {
    const out = applyOffsetsToHistory(base, { temperatureC: 10, humidityPct: 0, pressureHpa: 0 }, 'psychrometric');
    expect(out[0]!.temperature).toBe(30);
    expect(out[0]!.humidity).toBeLessThan(50);
    expect(out[0]!.humidity).toBeGreaterThan(0);
  });
});

describe('normalCdf and evaluateThresholds', () => {
  test('normalCdf matches standard normal quantiles', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 5);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
    expect(normalCdf(Number.NaN)).toBe(0.5);
  });

  test('evaluates exceedance and crossing ETA', () => {
    const output = makeOutput([
      { ts: 1000, point: { temperature: 20 }, std: { temperature: 1 } },
      { ts: 2000, point: { temperature: 26 }, std: { temperature: 1 } },
      { ts: 3000, point: { temperature: 24 }, std: { temperature: 1 } },
    ]);
    const [hot, cool] = evaluateThresholds(output, [
      { id: 'hot', metric: 'temperature', operator: '>', threshold: 25 },
      { id: 'cool', metric: 'temperature', operator: '<', threshold: 21 },
    ]);
    expect(hot!.firstCrossTimestamp).toBe(2000);
    expect(hot!.peakProbability).toBeGreaterThan(0.8);
    expect(hot!.peakValue).toBe(26);
    expect(cool!.firstCrossTimestamp).toBe(1000);
    expect(cool!.peakValue).toBe(20);
  });
});

describe('computeAccuracyStats', () => {
  const t0 = new Date('2026-01-01T00:00:00Z').getTime();
  const run: SavedForecastRun = {
    id: 'run-1',
    label: 'Test',
    deviceSerial: 1,
    deviceName: 'Sensor 1',
    savedAt: new Date(t0),
    config: { label: 'A', horizonMinutes: 60, historyDays: 7, offsetMode: 'bias', offsets: ZERO_OFFSETS },
    anchorTimestamp: t0,
    output: makeOutput([
      { ts: t0, point: { temperature: 20 }, std: { temperature: 1 } },
      { ts: t0 + 30 * 60_000, point: { temperature: 24 }, std: { temperature: 1 } },
      { ts: t0 + 120 * 60_000, point: { temperature: 30 }, std: { temperature: 1 } },
    ]),
  };

  test('computes MAE, RMSE, bias, and ±1σ coverage while skipping unmatched horizons', () => {
    const actuals: DataPoint[] = [
      { timestamp: new Date(t0 + 2 * 60_000), temperature: 20, humidity: 50, airPressure: 1013 },
      { timestamp: new Date(t0 + 31 * 60_000), temperature: 22, humidity: 50, airPressure: 1013 },
    ];
    const stats = computeAccuracyStats(run, actuals, 'temperature');
    expect(stats).not.toBeNull();
    expect(stats!.matchedSamples).toBe(2);
    expect(stats!.mae).toBeCloseTo(1, 5);
    expect(stats!.rmse).toBeCloseTo(Math.SQRT2, 5);
    expect(stats!.bias).toBeCloseTo(1, 5);
    expect(stats!.withinOneSigmaPct).toBeCloseTo(50, 5);
  });

  test('returns null when no actuals fall inside the match window', () => {
    const actuals: DataPoint[] = [
      { timestamp: new Date(t0 + 600 * 60_000), temperature: 20, humidity: 50, airPressure: 1013 },
    ];
    expect(computeAccuracyStats(run, actuals, 'temperature')).toBeNull();
  });
});
