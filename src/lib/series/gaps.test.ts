import { describe, expect, test } from 'bun:test';
import type { DataPoint } from '@common';
import { buildSeriesDataWithGaps, computeGapThreshold } from './gaps';

function makePoint(timestampMs: number, temperature: number): { time: number; point: DataPoint } {
  return {
    time: timestampMs,
    point: {
      timestamp: new Date(timestampMs),
      temperature,
      humidity: 50,
      airPressure: 1013,
      gasResistance: 1000,
    },
  };
}

describe('buildSeriesDataWithGaps', () => {
  test('preserves null gap markers even when segments exceed decimation threshold', () => {
    const base = 1_700_000_000_000;
    const step = 60_000; // 1 min
    const beforeGap = Array.from({ length: 250 }, (_, i) => makePoint(base + i * step, 20 + (i % 5)));
    // 3-hour outage gap
    const afterStart = base + 250 * step + 3 * 60 * 60 * 1000;
    const afterGap = Array.from({ length: 250 }, (_, i) => makePoint(afterStart + i * step, 25 + (i % 5)));

    const sorted = [...beforeGap, ...afterGap];
    const threshold = computeGapThreshold(sorted.map((s) => s.point));
    expect(threshold).toBe(step * 10);

    const series = buildSeriesDataWithGaps(sorted, (p) => p.temperature, threshold, 200);
    const nullPoints = series.filter((pt) => pt.y === null);

    expect(nullPoints).toHaveLength(1);
    const nullIndex = series.findIndex((pt) => pt.y === null);
    expect(nullIndex).toBe(100);
    expect(series.length).toBe(201);
  });
});
