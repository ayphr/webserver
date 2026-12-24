import { describe, expect, test } from 'bun:test';
import { computeSolarFeatures } from './solar';
import { robustScale } from './signal';
import { Arbitrator } from './arbitrator';
import type { ForecastTriple, StateFrame } from './types';

function makeFrame(timestamp: number, temperature: number, mixingRatio: number, pressure: number): StateFrame {
  return {
    timestamp,
    dt: 60,
    temperature,
    humidity: 50,
    pressure,
    saturationVapourPressure: 23,
    actualVapourPressure: 11.5,
    dewPoint: 10,
    vapourPressureDeficit: 1.15,
    mixingRatio,
    absoluteHumidity: 8,
    enthalpy: 40,
    wetBulb: 14,
    moistAirDensity: 1.2,
    smoothedTemperature: temperature,
    temperatureRate: 0,
    temperatureAcceleration: 0,
    smoothedMixingRatio: mixingRatio,
    mixingRatioRate: 0,
    mixingRatioAcceleration: 0,
    smoothedPressure: pressure,
    pressureRate: 0,
    pressureAcceleration: 0,
    temperatureNoise: 0,
    mixingRatioNoise: 0,
    pressureNoise: 0,
    isChangepoint: false,
    dominantPeriods: [],
  };
}

describe('computeSolarFeatures', () => {
  test('computes diurnal harmonics without coordinates', () => {
    const ts = Date.UTC(2026, 5, 21, 12, 0, 0) / 1000;
    const f = computeSolarFeatures(ts);
    expect(f.dayFraction).toBeCloseTo(0.5, 4);
    expect(f.daySin).toBeCloseTo(0, 4);
    expect(f.dayCos).toBeCloseTo(-1, 4);
    expect(f.solarElevationDeg).toBeNull();
    expect(f.clearSkyProxy).toBeNull();
  });

  test('computes positive elevation at solar noon and negative at midnight', () => {
    const coords = { latitude: -30.2963, longitude: 153.1135 };
    // UTC 02:00 is ~12:12 local solar time at 153.1E
    const noonUtc = Date.UTC(2026, 0, 15, 2, 0, 0) / 1000;
    const midnightUtc = Date.UTC(2026, 0, 15, 14, 0, 0) / 1000;

    const noon = computeSolarFeatures(noonUtc, coords);
    const midnight = computeSolarFeatures(midnightUtc, coords);

    expect(noon.solarElevationDeg).not.toBeNull();
    expect(noon.solarElevationDeg!).toBeGreaterThan(60);
    expect(noon.clearSkyProxy!).toBeGreaterThan(0.8);

    expect(midnight.solarElevationDeg).not.toBeNull();
    expect(midnight.solarElevationDeg!).toBeLessThan(-20);
    expect(midnight.clearSkyProxy).toBe(0);
  });
});

describe('robustScale floor', () => {
  test('respects custom per-variable floor for mixingRatio', () => {
    const tiny = [0, 0, 0, 0, 1e-6];
    expect(robustScale(tiny, 1e-5)).toBe(1e-5);
    expect(robustScale(tiny, 0.02)).toBe(0.02);
    expect(robustScale(tiny)).toBe(1e-4);
  });
});

describe('Arbitrator empirical errorScales and horizon aggregation', () => {
  test('blends empirical errorScales into variance after scored rounds', () => {
    const arb = new Arbitrator(['M00', 'M01'], [60, 120]);
    const bigErrorPreds: ForecastTriple[][] = [
      [
        { temperature: 30, mixingRatio: 0.01, pressure: 1013 },
        { temperature: 30, mixingRatio: 0.01, pressure: 1013 },
      ],
      [
        { temperature: 20, mixingRatio: 0.01, pressure: 1013 },
        { temperature: 20, mixingRatio: 0.01, pressure: 1013 },
      ],
    ];

    const initialBlend = arb.blend(0, bigErrorPreds);
    const initialVar = initialBlend.variance[0]!;

    // Observe several rounds with actual temperature = 20 so M01 wins strongly on horizon 0
    for (let i = 0; i < 12; i += 1) {
      const t = 1000 + i * 60;
      arb.observe(makeFrame(t, 20, 0.01, 1013));
      arb.pushPredictions(t, bigErrorPreds);
    }

    const trainedBlend = arb.blend(0, bigErrorPreds);
    expect(trainedBlend.variance[0]!).not.toBe(initialVar);
    expect(trainedBlend.triple.temperature).toBeLessThan(initialBlend.triple.temperature);

    const agg = arb.algorithmWeightsAggregate();
    expect(agg.length).toBe(2);
    expect(agg[0]!.id).toBe('M01');
    expect(arb.topAlgorithmsAggregate(1)).toEqual(['M01']);
  });

  test('applies EWMA residual-bias correction and drops spread double-counting once warmed up', () => {
    const arb = new Arbitrator(['M00', 'M01'], [60]);
    // Both experts systematically under-predict by 0.5°C when actual is 20.5°C.
    const coolPreds: ForecastTriple[][] = [
      [{ temperature: 20.0, mixingRatio: 0.01, pressure: 1013 }],
      [{ temperature: 20.0, mixingRatio: 0.01, pressure: 1013 }],
    ];

    for (let i = 0; i < 30; i += 1) {
      const t = 1000 + i * 60;
      arb.observe(makeFrame(t, 20.5, 0.01, 1013));
      arb.pushPredictions(t, coolPreds);
    }

    const calibrated = arb.blend(0, coolPreds);
    expect(calibrated.triple.temperature).toBeGreaterThan(20.1);
    expect(calibrated.triple.temperature).toBeLessThanOrEqual(20.5);

    // Wide expert disagreement should not inflate variance once calibrated.
    const divergentPreds: ForecastTriple[][] = [
      [{ temperature: 10.0, mixingRatio: 0.01, pressure: 1013 }],
      [{ temperature: 30.0, mixingRatio: 0.01, pressure: 1013 }],
    ];
    const divBlend = arb.blend(0, divergentPreds);
    expect(Math.sqrt(divBlend.variance[0]!)).toBeLessThan(2.0);
  });
});
