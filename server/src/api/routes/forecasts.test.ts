import { describe, expect, test } from 'bun:test';
import { parseSavedForecastInput } from './forecasts';

function validPayload() {
  return {
    label: 'Baseline 24h',
    deviceSerial: 12345,
    deviceName: 'Living Room Sensor',
    anchorTimestamp: Date.now(),
    config: {
      label: 'Baseline 24h',
      horizonMinutes: 1440,
      historyDays: 7,
      offsetMode: 'psychrometric',
      offsets: {
        temperatureC: 1.5,
        humidityPct: -5,
        pressureHpa: 0,
      },
    },
    output: {
      generatedAt: Date.now(),
      anchorTimestamp: Date.now(),
      activeRegime: {
        name: 'diurnal',
        topAlgorithms: ['M01'],
      },
      horizons: [
        {
          horizonSeconds: 300,
          targetTimestamp: Date.now() + 300_000,
          point: { temperature: 21.5 },
          uncertainty: { temperature: 0.4 },
        },
      ],
    },
  };
}

describe('parseSavedForecastInput', () => {
  test('accepts a valid team-shared forecast payload', () => {
    const result = parseSavedForecastInput(validPayload());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.label).toBe('Baseline 24h');
      expect(result.value.deviceSerial).toBe(12345);
      expect(result.value.config.horizonMinutes).toBe(1440);
      expect(result.value.config.offsetMode).toBe('psychrometric');
    }
  });

  test('rejects empty or oversized labels', () => {
    const empty = validPayload();
    empty.label = '   ';
    expect(parseSavedForecastInput(empty).ok).toBe(false);

    const long = validPayload();
    long.label = 'a'.repeat(81);
    expect(parseSavedForecastInput(long).ok).toBe(false);
  });

  test('rejects invalid deviceSerial or offsetMode', () => {
    const badSerial = validPayload();
    badSerial.deviceSerial = -1;
    expect(parseSavedForecastInput(badSerial).ok).toBe(false);

    const badMode = validPayload();
    (badMode.config as { offsetMode: string }).offsetMode = 'invalid';
    expect(parseSavedForecastInput(badMode).ok).toBe(false);
  });

  test('rejects missing horizons or non-finite offsets', () => {
    const noHorizons = validPayload();
    noHorizons.output.horizons = [];
    expect(parseSavedForecastInput(noHorizons).ok).toBe(false);

    const nanOffset = validPayload();
    nanOffset.config.offsets.temperatureC = Number.NaN;
    expect(parseSavedForecastInput(nanOffset).ok).toBe(false);
  });
});
