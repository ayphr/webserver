import type { DataPoint } from '../types';

export type SiblingFusionOptions = {
  /** Only synthesize sibling points inside gaps larger than this (ms). Default: 10 minutes. */
  gapThresholdMs?: number;
  /** Maximum distance in time from a sibling sample to consider it valid (ms). Default: 15 minutes. */
  maxSiblingDeltaMs?: number;
  /** Bias correction computed from overlapping readings so sibling sensors match the primary baseline. */
  applyBiasCorrection?: boolean;
};

export type SiblingFusionResult = {
  points: DataPoint[];
  filledCount: number;
  siblingsUsed: number;
  biasApplied: {
    temperature: number;
    humidity: number;
    airPressure: number;
  };
};

function toMs(d: Date | string | number): number {
  return d instanceof Date ? d.getTime() : new Date(d).getTime();
}

/**
 * Fuses telemetry from sibling devices in the same Location to bridge missing
 * gaps in the primary sensor history, with optional median bias correction
 * computed over overlapping timestamps.
 */
export function fuseSiblingHistories(
  primary: DataPoint[],
  siblings: DataPoint[][],
  options: SiblingFusionOptions = {},
): SiblingFusionResult {
  const gapThresholdMs = options.gapThresholdMs ?? 10 * 60_000;
  const maxSiblingDeltaMs = options.maxSiblingDeltaMs ?? 15 * 60_000;
  const applyBias = options.applyBiasCorrection ?? true;

  const sortedPrimary = [...primary]
    .filter((p) => Number.isFinite(toMs(p.timestamp)))
    .sort((a, b) => toMs(a.timestamp) - toMs(b.timestamp));

  const validSiblings = siblings
    .map((list) =>
      [...list]
        .filter((p) => Number.isFinite(toMs(p.timestamp)))
        .sort((a, b) => toMs(a.timestamp) - toMs(b.timestamp)),
    )
    .filter((list) => list.length > 0);

  if (sortedPrimary.length === 0 || validSiblings.length === 0) {
    return {
      points: sortedPrimary,
      filledCount: 0,
      siblingsUsed: 0,
      biasApplied: { temperature: 0, humidity: 0, airPressure: 0 },
    };
  }

  // Merge all sibling samples sorted by time.
  const combinedSiblings: Array<{ ts: number; temperature: number; humidity: number; airPressure: number }> = [];
  for (const list of validSiblings) {
    for (const p of list) {
      if (
        typeof p.temperature !== 'number'
        || typeof p.humidity !== 'number'
        || typeof p.airPressure !== 'number'
      ) continue;
      combinedSiblings.push({
        ts: toMs(p.timestamp),
        temperature: p.temperature,
        humidity: p.humidity,
        airPressure: p.airPressure,
      });
    }
  }
  combinedSiblings.sort((a, b) => a.ts - b.ts);

  // Helper to find the nearest sibling reading within maxSiblingDeltaMs.
  const findNearest = (targetMs: number) => {
    let lo = 0;
    let hi = combinedSiblings.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (combinedSiblings[mid]!.ts < targetMs) lo = mid + 1;
      else hi = mid;
    }
    let best = combinedSiblings[lo]!;
    if (lo > 0) {
      const prev = combinedSiblings[lo - 1]!;
      if (Math.abs(prev.ts - targetMs) < Math.abs(best.ts - targetMs)) best = prev;
    }
    return Math.abs(best.ts - targetMs) <= maxSiblingDeltaMs ? best : null;
  };

  // Compute additive bias correction over overlapping primary/sibling readings.
  let tempBias = 0;
  let humBias = 0;
  let presBias = 0;
  if (applyBias) {
    let tempSum = 0;
    let humSum = 0;
    let presSum = 0;
    let matches = 0;
    for (const p of sortedPrimary) {
      if (
        typeof p.temperature !== 'number'
        || typeof p.humidity !== 'number'
        || typeof p.airPressure !== 'number'
      ) continue;
      const near = findNearest(toMs(p.timestamp));
      if (!near) continue;
      tempSum += p.temperature - near.temperature;
      humSum += p.humidity - near.humidity;
      presSum += p.airPressure - near.airPressure;
      matches += 1;
    }
    if (matches >= 3) {
      tempBias = tempSum / matches;
      humBias = humSum / matches;
      presBias = presSum / matches;
    }
  }

  // Insert bias-adjusted sibling points inside gaps of the primary stream.
  const fused: DataPoint[] = [];
  let filledCount = 0;
  const pushIfInsideGap = (startMs: number, endMs: number) => {
    if (endMs - startMs <= gapThresholdMs) return;
    for (const s of combinedSiblings) {
      if (s.ts <= startMs + 60_000) continue;
      if (s.ts >= endMs - 60_000) break;
      const last = fused[fused.length - 1];
      if (last && s.ts - toMs(last.timestamp) < 60_000) continue;
      fused.push({
        timestamp: new Date(s.ts),
        temperature: s.temperature + tempBias,
        humidity: Math.max(0, Math.min(100, s.humidity + humBias)),
        airPressure: Math.max(100, s.airPressure + presBias),
      });
      filledCount += 1;
    }
  };

  for (let i = 0; i < sortedPrimary.length; i += 1) {
    const curr = sortedPrimary[i]!;
    if (i > 0) {
      pushIfInsideGap(toMs(sortedPrimary[i - 1]!.timestamp), toMs(curr.timestamp));
    }
    fused.push(curr);
  }

  return {
    points: fused,
    filledCount,
    siblingsUsed: validSiblings.length,
    biasApplied: { temperature: tempBias, humidity: humBias, airPressure: presBias },
  };
}
