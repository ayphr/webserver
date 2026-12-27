import {
  FORECAST_STEP_SECONDS,
  forecastFromHistory,
  forecastHorizons,
  type DataPoint,
} from '@common';

export type BacktestMetric = 'temperature' | 'humidity' | 'pressure';

export type BacktestWindowResult = {
  cutoffTimestamp: number;
  trainSamples: number;
  matchedSamples: number;
  mae: number;
  rmse: number;
  bias: number;
  withinOneSigmaPct: number;
  withinTwoSigmaPct: number;
  topAlgorithm: string | null;
};

export type BacktestSummary = {
  metric: BacktestMetric;
  horizonMinutes: number;
  windowsRun: number;
  matchedSamples: number;
  mae: number;
  rmse: number;
  bias: number;
  withinOneSigmaPct: number;
  withinTwoSigmaPct: number;
  windows: BacktestWindowResult[];
};

export type BacktestOptions = {
  metric: BacktestMetric;
  horizonMinutes: number;
  windowCount?: number;
  maxMatchMs?: number;
  coords?: { latitude: number; longitude: number } | null;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
};

function toMs(d: Date | string | number): number {
  return d instanceof Date ? d.getTime() : new Date(d).getTime();
}

function metricValue(p: DataPoint, metric: BacktestMetric): number | null {
  if (metric === 'pressure') return p.airPressure;
  return p[metric];
}

function findNearestActual(
  sorted: Array<{ ts: number; value: number }>,
  targetMs: number,
  maxMatchMs: number,
): { ts: number; value: number } | null {
  if (sorted.length === 0) return null;
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]!.ts < targetMs) lo = mid + 1;
    else hi = mid;
  }
  let best = sorted[lo]!;
  if (lo > 0) {
    const prev = sorted[lo - 1]!;
    if (Math.abs(prev.ts - targetMs) < Math.abs(best.ts - targetMs)) best = prev;
  }
  return Math.abs(best.ts - targetMs) <= maxMatchMs ? best : null;
}

/**
 * Runs a walk-forward backtest across evenly spaced historical cutoffs,
 * evaluating point accuracy (MAE, RMSE, Bias) and uncertainty calibration
 * (±1σ and ±2σ coverage percentages) against realized future observations.
 */
export async function runWalkForwardBacktest(
  points: DataPoint[],
  options: BacktestOptions,
): Promise<BacktestSummary | null> {
  const { metric, horizonMinutes } = options;
  const windowCount = Math.max(1, Math.min(12, Math.round(options.windowCount ?? 4)));
  const maxMatchMs = options.maxMatchMs ?? 15 * 60_000;
  const horizonMs = horizonMinutes * 60_000;

  const sorted = [...points]
    .filter((p) => Number.isFinite(toMs(p.timestamp)))
    .sort((a, b) => toMs(a.timestamp) - toMs(b.timestamp));

  if (sorted.length < 16) return null;

  const startMs = toMs(sorted[0]!.timestamp);
  const endMs = toMs(sorted[sorted.length - 1]!.timestamp);
  const totalSpanMs = endMs - startMs;
  if (totalSpanMs <= horizonMs + 5 * 60_000) return null;

  // Place cutoffs between 40% of the span and (end - horizonMs) so every window
  // has both sufficient warm-up history and full future ground truth.
  const earliestCutoff = startMs + totalSpanMs * 0.4;
  const latestCutoff = endMs - horizonMs;
  if (latestCutoff < earliestCutoff) return null;

  const cutoffs: number[] = [];
  if (windowCount === 1) {
    cutoffs.push(latestCutoff);
  } else {
    const step = (latestCutoff - earliestCutoff) / (windowCount - 1);
    for (let i = 0; i < windowCount; i += 1) {
      cutoffs.push(earliestCutoff + i * step);
    }
  }

  const actualSeries = sorted
    .map((p) => ({
      ts: toMs(p.timestamp),
      value: metricValue(p, metric),
    }))
    .filter((entry): entry is { ts: number; value: number } => typeof entry.value === 'number' && Number.isFinite(entry.value));

  const horizons = forecastHorizons(horizonMinutes * 60, FORECAST_STEP_SECONDS);
  const windows: BacktestWindowResult[] = [];

  let totalMatched = 0;
  let totalAbs = 0;
  let totalSq = 0;
  let totalErr = 0;
  let totalIn1 = 0;
  let totalIn2 = 0;

  for (let w = 0; w < cutoffs.length; w += 1) {
    if (options.signal?.aborted) throw new DOMException('Backtest cancelled', 'AbortError');
    const cutoff = cutoffs[w]!;
    const train = sorted.filter((p) => toMs(p.timestamp) <= cutoff);
    if (train.length < 8) continue;

    const output = await forecastFromHistory(train, {
      horizons,
      coords: options.coords,
    });
    if (!output) continue;

    let count = 0;
    let absSum = 0;
    let sqSum = 0;
    let errSum = 0;
    let in1 = 0;
    let in2 = 0;

    for (const h of output.horizons) {
      const actual = findNearestActual(actualSeries, h.targetTimestamp, maxMatchMs);
      if (!actual) continue;
      const predicted = h.point[metric];
      const std = h.uncertainty[metric];
      if (!Number.isFinite(predicted) || !Number.isFinite(actual.value)) continue;
      const err = predicted - actual.value;
      count += 1;
      absSum += Math.abs(err);
      sqSum += err * err;
      errSum += err;
      if (Number.isFinite(std) && Math.abs(err) <= std) in1 += 1;
      if (Number.isFinite(std) && Math.abs(err) <= 2 * std) in2 += 1;
    }

    if (count === 0) continue;
    windows.push({
      cutoffTimestamp: cutoff,
      trainSamples: train.length,
      matchedSamples: count,
      mae: absSum / count,
      rmse: Math.sqrt(sqSum / count),
      bias: errSum / count,
      withinOneSigmaPct: (in1 / count) * 100,
      withinTwoSigmaPct: (in2 / count) * 100,
      topAlgorithm: output.activeRegime.topAlgorithms[0] ?? null,
    });

    totalMatched += count;
    totalAbs += absSum;
    totalSq += sqSum;
    totalErr += errSum;
    totalIn1 += in1;
    totalIn2 += in2;

    options.onProgress?.((w + 1) / cutoffs.length);
  }

  if (totalMatched === 0 || windows.length === 0) return null;
  options.onProgress?.(1);

  return {
    metric,
    horizonMinutes,
    windowsRun: windows.length,
    matchedSamples: totalMatched,
    mae: totalAbs / totalMatched,
    rmse: Math.sqrt(totalSq / totalMatched),
    bias: totalErr / totalMatched,
    withinOneSigmaPct: (totalIn1 / totalMatched) * 100,
    withinTwoSigmaPct: (totalIn2 / totalMatched) * 100,
    windows,
  };
}
