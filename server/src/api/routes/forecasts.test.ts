import { describe, expect, test } from 'bun:test';
import {
  parseForecastPresetInput,
  parseForecastRuleInput,
  parseSavedForecastInput,
  parseSavedForecastUpdate,
} from './forecasts';

function validPayload() {
  return {
    label: 'Baseline 24h',
    notes: 'Measured before AC maintenance',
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
  test('accepts a valid team-shared forecast payload with notes', () => {
    const result = parseSavedForecastInput(validPayload());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.label).toBe('Baseline 24h');
      expect(result.value.notes).toBe('Measured before AC maintenance');
      expect(result.value.deviceSerial).toBe(12345);
    }
  });

  test('rejects empty or oversized labels and notes', () => {
    const empty = validPayload();
    empty.label = '   ';
    expect(parseSavedForecastInput(empty).ok).toBe(false);

    const long = validPayload();
    long.label = 'a'.repeat(81);
    expect(parseSavedForecastInput(long).ok).toBe(false);

    const longNotes = validPayload();
    longNotes.notes = 'n'.repeat(501);
    expect(parseSavedForecastInput(longNotes).ok).toBe(false);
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

describe('parseSavedForecastUpdate', () => {
  test('accepts label and/or notes updates', () => {
    const r1 = parseSavedForecastUpdate({ label: 'Updated Run' });
    expect(r1.ok).toBe(true);
    const r2 = parseSavedForecastUpdate({ notes: 'Added context' });
    expect(r2.ok).toBe(true);
  });

  test('rejects empty update payloads', () => {
    expect(parseSavedForecastUpdate({}).ok).toBe(false);
    expect(parseSavedForecastUpdate({ label: '  ' }).ok).toBe(false);
  });
});

describe('parseForecastPresetInput', () => {
  test('accepts a valid preset config', () => {
    const result = parseForecastPresetInput({
      name: 'Week-long coupled',
      config: validPayload().config,
      metrics: ['temperature', 'dewPoint'],
      showBands: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.metrics).toEqual(['temperature', 'dewPoint']);
    }
  });

  test('rejects invalid metric keys', () => {
    const result = parseForecastPresetInput({
      name: 'Bad preset',
      config: validPayload().config,
      metrics: ['notAMetric'],
      showBands: false,
    });
    expect(result.ok).toBe(false);
  });
});

describe('parseForecastRuleInput', () => {
  test('accepts valid threshold rules', () => {
    const result = parseForecastRuleInput({ metric: 'temperature', operator: '>', threshold: 28.5 });
    expect(result.ok).toBe(true);
  });

  test('rejects invalid operator or non-finite threshold', () => {
    expect(parseForecastRuleInput({ metric: 'temperature', operator: '=', threshold: 20 }).ok).toBe(false);
    expect(parseForecastRuleInput({ metric: 'temperature', operator: '>', threshold: Number.POSITIVE_INFINITY }).ok).toBe(false);
  });
});
