import { describe, expect, test } from 'bun:test';
import type { DataPoint } from '../types';
import { fuseSiblingHistories } from './siblingFusion';

function pt(minutes: number, temperature: number, humidity = 50, airPressure = 1013): DataPoint {
  return {
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, minutes)),
    temperature,
    humidity,
    airPressure,
  };
}

describe('fuseSiblingHistories', () => {
  test('returns primary unchanged when no siblings are provided', () => {
    const primary = [pt(0, 20), pt(30, 21)];
    const result = fuseSiblingHistories(primary, []);
    expect(result.filledCount).toBe(0);
    expect(result.siblingsUsed).toBe(0);
    expect(result.points.length).toBe(2);
  });

  test('fills large gaps with bias-corrected sibling observations', () => {
    // Primary has readings at 0, 2, 4, 6 (overlapping sibling) and then a 30-min gap to 36.
    const primary = [pt(0, 22), pt(2, 22), pt(4, 22), pt(6, 22), pt(36, 22)];
    // Sibling reads consistently 2°C colder across all timestamps.
    const sibling = [
      pt(0, 20),
      pt(2, 20),
      pt(4, 20),
      pt(6, 20),
      pt(12, 20),
      pt(18, 20),
      pt(24, 20),
      pt(30, 20),
      pt(36, 20),
    ];

    const result = fuseSiblingHistories(primary, [sibling], {
      gapThresholdMs: 10 * 60_000,
      applyBiasCorrection: true,
    });

    expect(result.siblingsUsed).toBe(1);
    expect(result.filledCount).toBe(4);
    expect(result.biasApplied.temperature).toBeCloseTo(2, 4);
    expect(result.points.length).toBe(9);

    const filledPoint = result.points.find((p) => p.timestamp.getTime() === pt(18, 20).timestamp.getTime());
    expect(filledPoint).toBeDefined();
    expect(filledPoint!.temperature).toBeCloseTo(22, 4);
  });

  test('does not insert sibling points inside continuous primary intervals', () => {
    const primary = [pt(0, 20), pt(5, 20), pt(10, 20)];
    const sibling = [pt(2, 20), pt(7, 20)];
    const result = fuseSiblingHistories(primary, [sibling], {
      gapThresholdMs: 10 * 60_000,
    });
    expect(result.filledCount).toBe(0);
    expect(result.points.length).toBe(3);
  });
});
