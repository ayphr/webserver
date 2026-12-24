import type { ForecastTriple, StateFrame } from './types';
import { emptyTriple } from './types';
import { robustScale } from './signal';
import { quantile } from './math';
import { frameValue } from './algorithms/helpers';

type PendingRound = {
  targetTime: number;
  /** One triple per algorithm, aligned with the bank order. */
  predictions: ForecastTriple[];
};

export type Blend = {
  triple: ForecastTriple;
  /** Per-variable predictive variance (temperature, mixing ratio, pressure). */
  variance: number[];
};

const HUBER_DELTA = 1.5;
/** Loss assigned to an expert that produced no finite prediction (the maximum). */
const MISSING_LOSS = 1;
/** Minimum robust scale per variable so normalisation never divides by ~zero. */
const SCALE_FLOOR = [0.02, 1e-5, 0.02];
/** Weight of the newest round in the adaptive per-horizon error scale. */
const ERROR_SCALE_ADAPT = 0.15;
/** Weight of the newest round in the online ensemble residual-bias EWMA. */
const BIAS_ADAPT = 0.05;
/** Maximum fraction of the estimated bias to apply so oscillating regimes don't lag. */
const BIAS_DAMPING = 0.3;
/** Converts mean absolute error (MAE) of a zero-mean Gaussian to 1σ: sqrt(π/2). */
const MAE_TO_STD = Math.sqrt(Math.PI / 2);
/** Number of scored rounds before empirical residual std reaches full weight. */
const CALIBRATION_WARMUP_ROUNDS = 6;
/** Number of scored rounds before online bias correction reaches full weight. */
const BIAS_WARMUP_ROUNDS = 12;
/** Minimum |bias| / MAE ratio before bias correction turns on (prevents phase lag on oscillating waves). */
const BIAS_SNR_THRESHOLD = 0.55;
/**
 * Quantile of the cross-expert absolute residuals used as the error scale. A
 * low quantile tracks the accuracy of the *good* experts rather than the median
 * (which the pathological experts inflate), so the loss measures how much worse
 * an expert is than a realistic best, not than the average of a broken field.
 */
const ERROR_SCALE_QUANTILE = 0.25;

function tripleValue(triple: ForecastTriple, index: number): number {
  if (index === 0) return triple.temperature;
  if (index === 1) return triple.mixingRatio;
  return triple.pressure;
}

function huber(residual: number): number {
  const magnitude = Math.abs(residual);
  return magnitude <= HUBER_DELTA
    ? 0.5 * residual * residual
    : HUBER_DELTA * (magnitude - 0.5 * HUBER_DELTA);
}

/**
 * Bounds the Huber loss to [0, 1). The multiplicative-weights update needs a
 * bounded loss: an unbounded one lets a single round with a large normalised
 * residual drive every rival weight to ~0, so the blend latches onto whichever
 * expert happened to win the most recent round and oscillates between adjacent
 * horizons. Saturating at 1 keeps every round's influence proportional to how
 * much worse an expert actually was.
 */
function normalisedLoss(residual: number): number {
  const h = huber(residual);
  return h / (1 + h);
}

/**
 * Fixed-Share expert aggregation. Every algorithm is an expert; the arbitrator
 * keeps a per-variable, per-horizon weight vector and updates it with a
 * multiplicative-weights rule against a bounded ledger of deferred predictions,
 * mixing a small share back to uniform so a regime change cannot permanently
 * silence a previously weak expert.
 */
export class Arbitrator {
  /** weights[variable][horizon][algorithm] */
  private readonly weights: number[][][];
  private readonly queues: PendingRound[][];
  private readonly capacities: number[];
  private readonly history: number[][] = [[], [], []];
  private readonly scales = SCALE_FLOOR.slice();
  /**
   * Adaptive error scale per variable and horizon. Forecast error grows with
   * lead time, so normalising a residual by the per-step observation noise makes
   * every long-horizon loss saturate at ~1 and the update stops discriminating.
   * Tracking the typical absolute error at each horizon keeps the loss
   * proportional to how much worse an expert really is.
   */
  private readonly errorScales: number[][];
  /** EWMA of (actual - ensemblePrediction) per variable and horizon for online bias correction. */
  private readonly ensembleBias: number[][];
  /** EWMA of |biasCorrectedEnsemblePrediction - actual| per variable and horizon for 1σ calibration. */
  private readonly ensembleAbsError: number[][];
  /** Number of scored rounds per variable and horizon, used to weight empirical uncertainty & bias. */
  private readonly roundCounts: number[][];
  readonly algorithmIds: string[];
  readonly horizons: number[];
  private readonly eta: number;
  private readonly share: number;

  constructor(
    algorithmIds: string[],
    horizons: number[],
    eta = 0.5,
    share = 0.003,
    dtFloor = 30,
  ) {
    this.algorithmIds = algorithmIds;
    this.horizons = horizons;
    this.eta = eta;
    this.share = share;
    const algorithmCount = algorithmIds.length;
    const uniform = 1 / algorithmCount;
    this.weights = [0, 1, 2].map(() =>
      horizons.map(() => new Array<number>(algorithmCount).fill(uniform)),
    );
    this.errorScales = [0, 1, 2].map((v) => horizons.map(() => SCALE_FLOOR[v]!));
    this.ensembleBias = [0, 1, 2].map(() => horizons.map(() => 0));
    this.ensembleAbsError = [0, 1, 2].map((v) => horizons.map(() => SCALE_FLOOR[v]!));
    this.roundCounts = [0, 1, 2].map(() => horizons.map(() => 0));
    this.queues = horizons.map(() => []);
    this.capacities = horizons.map((horizon) => Math.ceil(horizon / dtFloor) + 4);
  }

  private refreshScales(): void {
    for (let v = 0; v < 3; v += 1) {
      const values = this.history[v]!;
      const deltas: number[] = [];
      for (let i = 1; i < values.length; i += 1) deltas.push(values[i]! - values[i - 1]!);
      this.scales[v] = robustScale(deltas, SCALE_FLOOR[v]!);
    }
  }

  private scoreRound(horizonIndex: number, round: PendingRound, frame: StateFrame): void {
    for (let v = 0; v < 3; v += 1) {
      const actual = frameValue(frame, v);
      if (!Number.isFinite(actual)) continue;
      const weights = this.weights[v]![horizonIndex]!;
      const smoothed = this.smoothedWeights(v, horizonIndex);
      const residual = new Array<number>(weights.length);

      let ensWeightedSum = 0;
      let ensWeightTotal = 0;
      for (let a = 0; a < weights.length; a += 1) {
        const prediction = round.predictions[a];
        const value = prediction ? tripleValue(prediction, v) : Number.NaN;
        residual[a] = Number.isFinite(value) ? value - actual : Number.NaN;
        if (Number.isFinite(value)) {
          ensWeightedSum += smoothed[a]! * value;
          ensWeightTotal += smoothed[a]!;
        }
      }

      // Scale each round by the robust typical error across experts, bounded
      // below by the sensor noise, so the loss reflects relative accuracy
      // rather than saturating for every expert at long horizons.
      const magnitudes: number[] = [];
      for (const r of residual) {
        if (Number.isFinite(r)) magnitudes.push(Math.abs(r));
      }
      const floor = this.scales[v]!;
      const target = magnitudes.length > 0 ? Math.max(quantile(magnitudes, ERROR_SCALE_QUANTILE), floor) : floor;
      const previous = this.errorScales[v]![horizonIndex]!;
      const scale = previous + ERROR_SCALE_ADAPT * (target - previous);
      this.errorScales[v]![horizonIndex] = scale;

      const prevRounds = this.roundCounts[v]![horizonIndex] ?? 0;
      if (ensWeightTotal > 0) {
        const ensPred = ensWeightedSum / ensWeightTotal;
        const prevBias = this.ensembleBias[v]![horizonIndex]!;
        const rawErr = actual - ensPred;
        const correctedAbsErr = Math.abs(ensPred + prevBias - actual);

        // Update ensemble MAE tracker (initialised directly on first scored round)
        const prevAbsErr = this.ensembleAbsError[v]![horizonIndex]!;
        this.ensembleAbsError[v]![horizonIndex] =
          prevRounds === 0
            ? Math.max(correctedAbsErr, SCALE_FLOOR[v]!)
            : prevAbsErr + ERROR_SCALE_ADAPT * (correctedAbsErr - prevAbsErr);

        // Update damped online residual bias, clamped to avoid outlier skew
        const maxBias = 3 * Math.max(scale, SCALE_FLOOR[v]!);
        const nextBias = prevBias + BIAS_ADAPT * (rawErr - prevBias);
        this.ensembleBias[v]![horizonIndex] = Math.max(-maxBias, Math.min(maxBias, nextBias));
      }
      this.roundCounts[v]![horizonIndex] = prevRounds + 1;

      let total = 0;
      for (let a = 0; a < weights.length; a += 1) {
        const r = residual[a]!;
        const loss = Number.isFinite(r) ? normalisedLoss(r / scale) : MISSING_LOSS;
        weights[a] = weights[a]! * Math.exp(-this.eta * loss) + 1e-12;
        total += weights[a]!;
      }

      if (total > 0) {
        for (let a = 0; a < weights.length; a += 1) weights[a] = weights[a]! / total;
      } else {
        weights.fill(1 / weights.length);
      }

      const uniformShare = this.share / weights.length;
      for (let a = 0; a < weights.length; a += 1) {
        weights[a] = (1 - this.share) * weights[a]! + uniformShare;
      }
    }
  }

  /** Resolve every deferred prediction whose target time has now passed. */
  observe(frame: StateFrame): void {
    for (let v = 0; v < 3; v += 1) {
      const value = frameValue(frame, v);
      if (!Number.isFinite(value)) continue;
      const values = this.history[v]!;
      values.push(value);
      if (values.length > 64) values.splice(0, values.length - 64);
    }
    this.refreshScales();

    for (let horizonIndex = 0; horizonIndex < this.queues.length; horizonIndex += 1) {
      const queue = this.queues[horizonIndex]!;
      while (queue.length > 0 && queue[0]!.targetTime <= frame.timestamp) {
        const round = queue.shift()!;
        this.scoreRound(horizonIndex, round, frame);
      }
    }
  }

  /** Defer the current predictions so they can be scored once their horizon lands. */
  pushPredictions(now: number, predictions: ForecastTriple[][]): void {
    for (let horizonIndex = 0; horizonIndex < this.horizons.length; horizonIndex += 1) {
      const queue = this.queues[horizonIndex]!;
      queue.push({
        targetTime: now + this.horizons[horizonIndex]!,
        predictions: predictions.map((perHorizon) => perHorizon[horizonIndex] ?? emptyTriple()),
      });
      if (queue.length > this.capacities[horizonIndex]!) queue.shift();
    }
  }

  /**
   * Trust in an expert should vary smoothly with the forecast horizon, but each
   * horizon learns its weights independently and the longest horizons see the
   * fewest scoring rounds. Averaging each weight vector with its immediate
   * horizon neighbours (the horizons are geometrically spaced, so neighbours are
   * adjacent in log-time) removes single-horizon glitches where an under-trained
   * horizon latches onto a different expert than the horizons around it.
   */
  private smoothedWeights(v: number, horizonIndex: number): number[] {
    const row = this.weights[v]!;
    const current = row[horizonIndex]!;
    const prev = horizonIndex > 0 ? row[horizonIndex - 1]! : null;
    const next = horizonIndex < row.length - 1 ? row[horizonIndex + 1]! : null;
    const norm = 2 + (prev ? 1 : 0) + (next ? 1 : 0);
    const smoothed = new Array<number>(current.length);
    for (let a = 0; a < current.length; a += 1) {
      let sum = 2 * current[a]!;
      if (prev) sum += prev[a]!;
      if (next) sum += next[a]!;
      smoothed[a] = sum / norm;
    }
    return smoothed;
  }

  /** Weighted ensemble mean (with damped EWMA bias correction) and calibrated variance for one horizon. */
  blend(horizonIndex: number, predictions: ForecastTriple[][]): Blend {
    const horizon = this.horizons[horizonIndex]!;
    const triple = emptyTriple();
    const variance = [0, 0, 0];

    for (let v = 0; v < 3; v += 1) {
      const weights = this.smoothedWeights(v, horizonIndex);
      let weightedSum = 0;
      let weightTotal = 0;
      for (let a = 0; a < weights.length; a += 1) {
        const value = tripleValue(predictions[a]?.[horizonIndex] ?? emptyTriple(), v);
        if (!Number.isFinite(value)) continue;
        weightedSum += weights[a]! * value;
        weightTotal += weights[a]!;
      }

      if (weightTotal <= 0) continue;
      const rawMean = weightedSum / weightTotal;
      let spread = 0;
      for (let a = 0; a < weights.length; a += 1) {
        const value = tripleValue(predictions[a]?.[horizonIndex] ?? emptyTriple(), v);
        if (!Number.isFinite(value)) continue;
        spread += (weights[a]! / weightTotal) * (value - rawMean) ** 2;
      }

      const rounds = this.roundCounts[v]![horizonIndex] ?? 0;
      const empWeight = Math.min(1, rounds / CALIBRATION_WARMUP_ROUNDS);

      // Apply SNR-gated EWMA bias correction only to diurnally driven
      // variables (temperature, mixing ratio). Barometric pressure behaves like
      // a slow random walk where residual-bias shifting introduces phase lag.
      let biasCorrection = 0;
      if (v !== 2) {
        const biasWeight = Math.min(1, rounds / BIAS_WARMUP_ROUNDS);
        const bias = this.ensembleBias[v]![horizonIndex]!;
        const absErr = Math.max(this.ensembleAbsError[v]![horizonIndex]!, SCALE_FLOOR[v]!);
        const biasSnr = Math.abs(bias) / absErr;
        const snrGate =
          biasSnr <= BIAS_SNR_THRESHOLD
            ? 0
            : Math.min(1, (biasSnr - BIAS_SNR_THRESHOLD) / (1 - BIAS_SNR_THRESHOLD));
        biasCorrection = biasWeight * snrGate * BIAS_DAMPING * bias;
      }
      const meanValue = rawMean + biasCorrection;

      if (v === 0) triple.temperature = meanValue;
      else if (v === 1) triple.mixingRatio = Math.max(0, meanValue);
      else triple.pressure = meanValue;

      const baseStd = this.scales[v]! * (0.3 + 1.5 * Math.sqrt(horizon / 3600));
      const empiricalStd = Math.max(
        this.ensembleAbsError[v]![horizonIndex]! * MAE_TO_STD,
        SCALE_FLOOR[v]!,
      );
      const blendedStd = (1 - empWeight) * baseStd + empWeight * empiricalStd;
      // Fade out cross-expert spread as empirical ensemble residual takes over
      // so uncertainty is not double-counted once calibrated.
      const uncalibratedSpread = (1 - empWeight) * spread;
      variance[v] = uncalibratedSpread + blendedStd * blendedStd;
    }

    return { triple, variance };
  }

  /** Algorithm ids ranked by mean weight across variables for a horizon. */
  topAlgorithms(horizonIndex: number, count: number): string[] {
    // Rank against the same horizon-smoothed weights `blend` uses so the
    // reported experts match the ones actually driving the forecast.
    const smoothed = [0, 1, 2].map((v) => this.smoothedWeights(v, horizonIndex));
    const scores = this.algorithmIds.map((_, a) => {
      let sum = 0;
      for (let v = 0; v < 3; v += 1) sum += smoothed[v]![a]!;
      return { id: this.algorithmIds[a]!, score: sum };
    });
    scores.sort((a, b) => b.score - a.score);
    return scores.slice(0, count).map((entry) => entry.id);
  }

  /** Full horizon-smoothed weight breakdown per algorithm, sorted by mean weight. */
  algorithmWeights(horizonIndex: number): {
    id: string;
    temperature: number;
    mixingRatio: number;
    pressure: number;
    mean: number;
  }[] {
    const safeIdx = Math.max(0, Math.min(this.horizons.length - 1, horizonIndex));
    const smoothed = [0, 1, 2].map((v) => this.smoothedWeights(v, safeIdx));
    return this.algorithmIds
      .map((id, a) => {
        const temperature = smoothed[0]![a] ?? 0;
        const mixingRatio = smoothed[1]![a] ?? 0;
        const pressure = smoothed[2]![a] ?? 0;
        return {
          id,
          temperature,
          mixingRatio,
          pressure,
          mean: (temperature + mixingRatio + pressure) / 3,
        };
      })
      .sort((a, b) => b.mean - a.mean);
  }

  /** Horizon-averaged weight breakdown across all horizons so reporting avoids sparse tail bias. */
  algorithmWeightsAggregate(): {
    id: string;
    temperature: number;
    mixingRatio: number;
    pressure: number;
    mean: number;
  }[] {
    const count = Math.max(1, this.horizons.length);
    return this.algorithmIds
      .map((id, a) => {
        let temperature = 0;
        let mixingRatio = 0;
        let pressure = 0;
        for (let h = 0; h < this.horizons.length; h += 1) {
          temperature += this.smoothedWeights(0, h)[a] ?? 0;
          mixingRatio += this.smoothedWeights(1, h)[a] ?? 0;
          pressure += this.smoothedWeights(2, h)[a] ?? 0;
        }
        temperature /= count;
        mixingRatio /= count;
        pressure /= count;
        return {
          id,
          temperature,
          mixingRatio,
          pressure,
          mean: (temperature + mixingRatio + pressure) / 3,
        };
      })
      .sort((a, b) => b.mean - a.mean);
  }

  /** Top algorithm ids ranked by horizon-averaged weight across all variables and horizons. */
  topAlgorithmsAggregate(count: number): string[] {
    return this.algorithmWeightsAggregate()
      .slice(0, count)
      .map((entry) => entry.id);
  }
}
