import type {
  AlgorithmWeightEntry,
  DataPoint,
  ForecastOutput,
  ReconstructedForecast,
} from '@common';
import {
  dewPointTemperature,
  relativeHumidityFromMixingRatio,
  mixingRatio as computeMixingRatio,
  clamp,
} from '@common';
import {
  convertTemperature,
  convertTemperatureDelta,
  temperatureUnitSymbol,
  type TemperatureUnit,
} from '../../lib/temperature';

export type MetricKey = keyof ReconstructedForecast;

export type OffsetMode = 'bias' | 'psychrometric';

export type WhatIfOffsets = {
  /** Always stored internally in °C */
  temperatureC: number;
  humidityPct: number;
  pressureHpa: number;
};

export const ZERO_OFFSETS: WhatIfOffsets = {
  temperatureC: 0,
  humidityPct: 0,
  pressureHpa: 0,
};

export type ScenarioConfig = {
  label: string;
  horizonMinutes: number;
  historyDays: number;
  offsetMode: OffsetMode;
  offsets: WhatIfOffsets;
};

export type MetricMeta = {
  key: MetricKey;
  label: string;
  shortLabel: string;
  unit: string;
  group: 'core' | 'psychrometric';
  color: string;
  decimals: number;
  description: string;
  axisId: 'y' | 'y1' | 'y2';
};

export const MODELLING_METRICS: MetricMeta[] = [
  {
    key: 'temperature',
    label: 'Temperature',
    shortLabel: 'Temp',
    unit: '°C',
    group: 'core',
    color: '--accent-orange-solid',
    decimals: 1,
    description: 'Ambient dry-bulb air temperature.',
    axisId: 'y',
  },
  {
    key: 'humidity',
    label: 'Humidity',
    shortLabel: 'RH',
    unit: '%',
    group: 'core',
    color: '--accent-blue-solid',
    decimals: 1,
    description: 'Relative humidity (0–100%).',
    axisId: 'y1',
  },
  {
    key: 'pressure',
    label: 'Air pressure',
    shortLabel: 'Pressure',
    unit: 'hPa',
    group: 'core',
    color: '--accent-purple-solid',
    decimals: 1,
    description: 'Barometric atmospheric pressure.',
    axisId: 'y2',
  },
  {
    key: 'dewPoint',
    label: 'Dew point',
    shortLabel: 'Dew pt',
    unit: '°C',
    group: 'psychrometric',
    color: '--accent-cyan-solid',
    decimals: 1,
    description: 'Temperature at which air becomes saturated and condensation begins.',
    axisId: 'y',
  },
  {
    key: 'wetBulb',
    label: 'Wet-bulb temp',
    shortLabel: 'Wet-bulb',
    unit: '°C',
    group: 'psychrometric',
    color: '--accent-teal-solid',
    decimals: 1,
    description: 'Lowest temperature reachable by evaporative cooling.',
    axisId: 'y',
  },
  {
    key: 'vapourPressureDeficit',
    label: 'Vapour pressure deficit',
    shortLabel: 'VPD',
    unit: 'kPa',
    group: 'psychrometric',
    color: '--accent-lime-solid',
    decimals: 2,
    description: 'Difference between saturation and actual vapour pressure (key for plant/HVAC stress).',
    axisId: 'y1',
  },
  {
    key: 'mixingRatio',
    label: 'Humidity ratio',
    shortLabel: 'Mix ratio',
    unit: 'kg/kg',
    group: 'psychrometric',
    color: '--accent-indigo-solid',
    decimals: 4,
    description: 'Mass of water vapour per unit mass of dry air (mass-conserved).',
    axisId: 'y1',
  },
  {
    key: 'absoluteHumidity',
    label: 'Absolute humidity',
    shortLabel: 'Abs hum',
    unit: 'g/m³',
    group: 'psychrometric',
    color: '--accent-aqua-solid',
    decimals: 2,
    description: 'Total mass of water vapour per cubic metre of air.',
    axisId: 'y1',
  },
  {
    key: 'enthalpy',
    label: 'Enthalpy',
    shortLabel: 'Enthalpy',
    unit: 'kJ/kg',
    group: 'psychrometric',
    color: '--accent-amber-solid',
    decimals: 2,
    description: 'Total heat content of moist air per kilogram of dry air.',
    axisId: 'y2',
  },
  {
    key: 'moistAirDensity',
    label: 'Air density',
    shortLabel: 'Density',
    unit: 'kg/m³',
    group: 'psychrometric',
    color: '--accent-rose-solid',
    decimals: 3,
    description: 'Density of moist air accounting for temperature, pressure, and vapour.',
    axisId: 'y2',
  },
  {
    key: 'saturationVapourPressure',
    label: 'Saturation vapour pressure',
    shortLabel: 'SVP',
    unit: 'hPa',
    group: 'psychrometric',
    color: '--accent-pink-solid',
    decimals: 2,
    description: 'Maximum equilibrium water vapour pressure at current temperature.',
    axisId: 'y2',
  },
  {
    key: 'actualVapourPressure',
    label: 'Actual vapour pressure',
    shortLabel: 'AVP',
    unit: 'hPa',
    group: 'psychrometric',
    color: '--accent-green-solid',
    decimals: 2,
    description: 'Partial pressure exerted by water vapour currently in the air.',
    axisId: 'y2',
  },
];

export const METRIC_BY_KEY: Record<MetricKey, MetricMeta> = Object.fromEntries(
  MODELLING_METRICS.map((m) => [m.key, m]),
) as Record<MetricKey, MetricMeta>;

export function isTempMetric(key: MetricKey): boolean {
  return key === 'temperature' || key === 'dewPoint' || key === 'wetBulb';
}

export function formatMetricUnit(key: MetricKey, tempUnit: TemperatureUnit): string {
  if (isTempMetric(key)) return temperatureUnitSymbol(tempUnit);
  return METRIC_BY_KEY[key].unit;
}

export function convertMetricValue(key: MetricKey, value: number, tempUnit: TemperatureUnit): number {
  if (isTempMetric(key)) return convertTemperature(value, tempUnit);
  return value;
}

export function convertMetricDelta(key: MetricKey, delta: number, tempUnit: TemperatureUnit): number {
  if (isTempMetric(key)) return convertTemperatureDelta(delta, tempUnit);
  return delta;
}

export const ALGORITHM_CATALOG: Record<string, { name: string; family: string; description: string }> = {
  M00: { name: 'Persistence', family: 'Baseline', description: 'Carries forward the latest smoothed observation.' },
  M01: { name: 'Kinematic Kalman (2D, tight)', family: 'State-space', description: 'Constant-velocity Kalman filter with low process noise.' },
  M02: { name: 'Kinematic Kalman (2D, reactive)', family: 'State-space', description: 'Constant-velocity Kalman filter responsive to rapid changes.' },
  M03: { name: 'Kinematic Kalman (3D, tight)', family: 'State-space', description: 'Constant-acceleration Kalman filter with smooth damping.' },
  M04: { name: 'Kinematic Kalman (3D, reactive)', family: 'State-space', description: 'Constant-acceleration Kalman filter tracking sharp inflection.' },
  M05: { name: 'Alpha-Beta-Gamma', family: 'State-space', description: 'Fixed-gain kinematic tracker for position, rate, and acceleration.' },
  M06: { name: 'Particle Filter', family: 'Bayesian', description: 'Sequential Monte Carlo ensemble capturing non-linear drift.' },
  M07: { name: 'Newton Cooling', family: 'Physics', description: 'Thermal relaxation model pulling temperature toward equilibrium.' },
  M08: { name: 'Psychrometric UKF', family: 'Physics', description: 'Unscented Kalman filter coupled through moist-air thermodynamics.' },
  M09: { name: 'Barometric Advective', family: 'Physics', description: 'Couples pressure tendency with advective temperature/moisture shifts.' },
  M10: { name: 'SES (α=0.3)', family: 'Smoothing', description: 'Simple exponential smoothing for noisy flat regimes.' },
  M11: { name: 'Holt Linear', family: 'Smoothing', description: 'Double exponential smoothing with local level and linear trend.' },
  M12: { name: 'Damped Holt (φ=0.98)', family: 'Smoothing', description: 'Linear trend with gradual damping over longer horizons.' },
  M13: { name: 'Holt-Winters Damped', family: 'Smoothing', description: 'Level, damped trend, and adaptive seasonal component.' },
  M14: { name: 'Theta Method', family: 'Smoothing', description: 'Decomposes curvature to balance short-term level and long-term drift.' },
  M15: { name: 'Harmonic OLS', family: 'Spectral', description: 'Fits detected diurnal and periodic harmonics with ordinary least squares.' },
  M16: { name: 'Singular Spectrum (SSA)', family: 'Spectral', description: 'Extracts dominant oscillatory modes via trajectory matrix decomposition.' },
  M17: { name: 'Levinson AR', family: 'Autoregressive', description: 'Autoregressive predictor solved via Levinson-Durbin recursion.' },
  M18: { name: 'RLS-AR(8, λ=0.98)', family: 'Autoregressive', description: 'Fast-adapting recursive least-squares AR(8) model.' },
  M19: { name: 'RLS-AR(8, λ=0.999)', family: 'Autoregressive', description: 'Long-memory recursive least-squares AR(8) model.' },
  M20: { name: 'Analog k-NN', family: 'Non-parametric', description: 'Matches recent trajectory shape against historical windows.' },
};

export const MIN_HORIZON_MINUTES = 30;
export const MAX_HORIZON_MINUTES = 14 * 24 * 60; // 14 days

/** Parses strings like "48h", "3d", "90m", "1.5d", or raw minutes "360". */
export function parseHorizonInput(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  const match = /^(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)?$/.exec(cleaned);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[2] ?? 'm';
  let minutes = value;
  if (unit.startsWith('h')) minutes = value * 60;
  else if (unit.startsWith('d')) minutes = value * 1440;
  minutes = Math.round(minutes);
  if (minutes < MIN_HORIZON_MINUTES || minutes > MAX_HORIZON_MINUTES) return null;
  return minutes;
}

export function formatHorizon(minutes: number): string {
  if (minutes >= 1440 && minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60}h`;
  if (minutes >= 1440) return `${(minutes / 1440).toFixed(1)}d`;
  if (minutes >= 60) return `${(minutes / 60).toFixed(1)}h`;
  return `${minutes}m`;
}

export function applyOffsetsToHistory(
  points: DataPoint[],
  offsets: WhatIfOffsets,
  mode: OffsetMode,
): DataPoint[] {
  if (
    offsets.temperatureC === 0 &&
    offsets.humidityPct === 0 &&
    offsets.pressureHpa === 0
  ) {
    return points;
  }

  return points.map((p) => {
    const nextTemp = p.temperature !== null ? p.temperature + offsets.temperatureC : null;
    const nextPressure = p.airPressure !== null ? Math.max(100, p.airPressure + offsets.pressureHpa) : null;

    if (mode === 'bias') {
      return {
        ...p,
        temperature: nextTemp,
        humidity: p.humidity !== null ? clamp(p.humidity + offsets.humidityPct, 0, 100) : null,
        airPressure: nextPressure,
      };
    }

    // Psychrometric coupled mode: preserve absolute moisture (mixing ratio) when temperature
    // shifts, then apply any explicit humidity adjustment within physical saturation limits.
    if (
      p.temperature === null ||
      p.humidity === null ||
      p.airPressure === null ||
      nextTemp === null ||
      nextPressure === null
    ) {
      return {
        ...p,
        temperature: nextTemp,
        humidity: p.humidity !== null ? clamp(p.humidity + offsets.humidityPct, 0, 100) : null,
        airPressure: nextPressure,
      };
    }
    const w0 = computeMixingRatio(p.temperature, p.humidity, p.airPressure);
    const rhAtNewTemp = relativeHumidityFromMixingRatio(nextTemp, w0, nextPressure);
    const nextHumidity = clamp(rhAtNewTemp + offsets.humidityPct, 0, 100);
    // Keep dew point sane implicitly by ensuring RH is physically bounded
    void dewPointTemperature(nextTemp, nextHumidity);

    return {
      ...p,
      temperature: nextTemp,
      humidity: nextHumidity,
      airPressure: nextPressure,
    };
  });
}

/** Standard normal CDF approximation (Abramowitz & Stegun 26.2.17). */
export function normalCdf(z: number): number {
  if (!Number.isFinite(z)) return 0.5;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

export type ThresholdRule = {
  id: string;
  metric: MetricKey;
  operator: '>' | '<';
  /** Stored in canonical metric unit (°C for temperatures) */
  threshold: number;
};

export type ThresholdEvaluation = {
  ruleId: string;
  peakProbability: number;
  etaTimestamp: number | null;
  peakValue: number;
  firstCrossTimestamp: number | null;
};

export function evaluateThresholds(
  output: ForecastOutput,
  rules: ThresholdRule[],
): ThresholdEvaluation[] {
  return rules.map((rule) => {
    let peakProbability = 0;
    let peakValue = rule.operator === '>' ? -Infinity : Infinity;
    let etaTimestamp: number | null = null;
    let firstCrossTimestamp: number | null = null;

    for (const h of output.horizons) {
      const mean = h.point[rule.metric];
      const std = Math.max(h.uncertainty[rule.metric], 1e-6);
      if (!Number.isFinite(mean)) continue;

      const prob =
        rule.operator === '>'
          ? 1 - normalCdf((rule.threshold - mean) / std)
          : normalCdf((rule.threshold - mean) / std);

      if (prob > peakProbability) {
        peakProbability = prob;
        etaTimestamp = h.targetTimestamp;
      }
      if (firstCrossTimestamp === null && prob >= 0.5) {
        firstCrossTimestamp = h.targetTimestamp;
      }
      if (rule.operator === '>' && mean > peakValue) peakValue = mean;
      if (rule.operator === '<' && mean < peakValue) peakValue = mean;
    }

    return {
      ruleId: rule.id,
      peakProbability,
      etaTimestamp: firstCrossTimestamp ?? etaTimestamp,
      peakValue: Number.isFinite(peakValue) ? peakValue : 0,
      firstCrossTimestamp,
    };
  });
}

export type SavedForecastRun = {
  id: string;
  teamId?: string;
  createdByUuid?: string;
  createdByUsername?: string;
  label: string;
  deviceSerial: number;
  deviceName: string;
  savedAt: string | Date;
  config: ScenarioConfig;
  anchorTimestamp: number;
  output: ForecastOutput;
};

export type AccuracyStats = {
  matchedSamples: number;
  mae: number;
  rmse: number;
  bias: number;
  withinOneSigmaPct: number;
};

export function computeAccuracyStats(
  run: SavedForecastRun,
  actualPoints: DataPoint[],
  metric: 'temperature' | 'humidity' | 'pressure',
): AccuracyStats | null {
  if (actualPoints.length === 0) return null;
  const sortedActual = actualPoints
    .map((p) => ({
      ts: p.timestamp.getTime(),
      value: metric === 'pressure' ? p.airPressure : p[metric],
    }))
    .filter((entry): entry is { ts: number; value: number } => entry.value !== null && Number.isFinite(entry.value))
    .sort((a, b) => a.ts - b.ts);
  if (sortedActual.length === 0) return null;

  let count = 0;
  let absSum = 0;
  let sqSum = 0;
  let errSum = 0;
  let inSigma = 0;
  const MAX_MATCH_MS = 10 * 60 * 1000;

  for (const h of run.output.horizons) {
    const target = h.targetTimestamp;
    // Binary search nearest actual reading
    let lo = 0;
    let hi = sortedActual.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sortedActual[mid]!.ts < target) lo = mid + 1;
      else hi = mid;
    }
    let best = sortedActual[lo]!;
    if (lo > 0) {
      const prev = sortedActual[lo - 1]!;
      if (Math.abs(prev.ts - target) < Math.abs(best.ts - target)) best = prev;
    }
    if (Math.abs(best.ts - target) > MAX_MATCH_MS) continue;

    const predicted = h.point[metric];
    const std = h.uncertainty[metric];
    const err = predicted - best.value;
    if (!Number.isFinite(err)) continue;

    count += 1;
    absSum += Math.abs(err);
    sqSum += err * err;
    errSum += err;
    if (Math.abs(err) <= std) inSigma += 1;
  }

  if (count === 0) return null;
  return {
    matchedSamples: count,
    mae: absSum / count,
    rmse: Math.sqrt(sqSum / count),
    bias: errSum / count,
    withinOneSigmaPct: (inSigma / count) * 100,
  };
}

export function exportForecastCsv(
  output: ForecastOutput,
  config: ScenarioConfig,
  deviceLabel: string,
  tempUnit: TemperatureUnit,
  selectedMetrics: MetricKey[],
): void {
  const weights: AlgorithmWeightEntry[] = output.activeRegime.algorithmWeights ?? [];
  const topWeights = weights
    .slice(0, 5)
    .map((w) => `${w.id}:${(w.mean * 100).toFixed(1)}%`)
    .join(' ');

  const lines: string[] = [
    `# Ayphr Modelling Export`,
    `# Device: ${deviceLabel}`,
    `# Generated: ${new Date(output.generatedAt).toISOString()}`,
    `# Anchor: ${new Date(output.anchorTimestamp).toISOString()}`,
    `# Horizon: ${formatHorizon(config.horizonMinutes)} (${config.horizonMinutes}m)`,
    `# History window: ${config.historyDays}d`,
    `# Offset mode: ${config.offsetMode}`,
    `# Offsets (C/%/hPa): ${config.offsets.temperatureC}/${config.offsets.humidityPct}/${config.offsets.pressureHpa}`,
    `# Top algorithms: ${topWeights || output.activeRegime.topAlgorithms.join(', ')}`,
  ];

  const headers = ['timestamp', 'horizon_seconds'];
  for (const key of selectedMetrics) {
    const unit = formatMetricUnit(key, tempUnit);
    headers.push(`${key} (${unit})`, `${key}_std (${unit})`);
  }
  lines.push(headers.join(','));

  for (const h of output.horizons) {
    const row = [new Date(h.targetTimestamp).toISOString(), String(h.horizonSeconds)];
    for (const key of selectedMetrics) {
      const m = METRIC_BY_KEY[key];
      const val = convertMetricValue(key, h.point[key], tempUnit);
      const std = convertMetricDelta(key, h.uncertainty[key], tempUnit);
      row.push(val.toFixed(m.decimals), std.toFixed(m.decimals));
    }
    lines.push(row.join(','));
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = deviceLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'device';
  a.download = `ayphr-forecast-${safeName}-${formatHorizon(config.horizonMinutes)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportComparisonCsv(
  outputA: ForecastOutput,
  configA: ScenarioConfig,
  outputB: ForecastOutput,
  configB: ScenarioConfig,
  deviceLabel: string,
  tempUnit: TemperatureUnit,
  selectedMetrics: MetricKey[],
): void {
  const lines: string[] = [
    `# Ayphr Modelling Comparison Export`,
    `# Device: ${deviceLabel}`,
    `# Generated: ${new Date().toISOString()}`,
    `# Scenario A: ${configA.label} (${formatHorizon(configA.horizonMinutes)}, ${configA.historyDays}d, ${configA.offsetMode})`,
    `# Scenario B: ${configB.label} (${formatHorizon(configB.horizonMinutes)}, ${configB.historyDays}d, ${configB.offsetMode})`,
  ];

  const headers = ['horizon_seconds', 'timestamp_a'];
  for (const key of selectedMetrics) {
    const unit = formatMetricUnit(key, tempUnit);
    headers.push(`${key}_A (${unit})`, `${key}_B (${unit})`, `${key}_delta_B_minus_A (${unit})`);
  }
  lines.push(headers.join(','));

  const len = Math.max(outputA.horizons.length, outputB.horizons.length);
  for (let i = 0; i < len; i += 1) {
    const hA = outputA.horizons[i];
    const hB = outputB.horizons[i];
    const horizonSec = hA?.horizonSeconds ?? hB?.horizonSeconds ?? 0;
    const ts = hA ? new Date(hA.targetTimestamp).toISOString() : '';
    const row = [String(horizonSec), ts];
    for (const key of selectedMetrics) {
      const m = METRIC_BY_KEY[key];
      const vA = hA ? convertMetricValue(key, hA.point[key], tempUnit) : Number.NaN;
      const vB = hB ? convertMetricValue(key, hB.point[key], tempUnit) : Number.NaN;
      const d = Number.isFinite(vA) && Number.isFinite(vB) ? vB - vA : Number.NaN;
      row.push(
        Number.isFinite(vA) ? vA.toFixed(m.decimals) : '',
        Number.isFinite(vB) ? vB.toFixed(m.decimals) : '',
        Number.isFinite(d) ? d.toFixed(m.decimals) : '',
      );
    }
    lines.push(row.join(','));
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = deviceLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'device';
  a.download = `ayphr-compare-${safeName}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

let workerSeq = 0;

/**
 * Runs forecastFromHistory in a dedicated Web Worker when supported, with
 * cancellation via AbortSignal. Falls back to the main thread if unavailable.
 */
export async function runForecastAsync(
  points: DataPoint[],
  horizons: number[],
  options: {
    onProgress?: (pct: number) => void;
    signal?: AbortSignal;
    coords?: { latitude: number; longitude: number } | null;
  } = {},
): Promise<ForecastOutput | null> {
  const { forecastFromHistory } = await import('@common');
  if (typeof Worker === 'undefined') {
    return forecastFromHistory(points, {
      horizons,
      coords: options.coords,
      onProgress: options.onProgress,
    });
  }

  return new Promise<ForecastOutput | null>((resolve, reject) => {
    const id = ++workerSeq;
    let worker: Worker;
    try {
      worker = new Worker(new URL('./forecastWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      void forecastFromHistory(points, {
        horizons,
        coords: options.coords,
        onProgress: options.onProgress,
      })
        .then(resolve)
        .catch(reject);
      return;
    }

    const cleanup = () => {
      options.signal?.removeEventListener('abort', onAbort);
      worker.terminate();
    };

    const onAbort = () => {
      cleanup();
      reject(new DOMException('Forecast cancelled', 'AbortError'));
    };

    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    options.signal?.addEventListener('abort', onAbort, { once: true });

    worker.onmessage = (
      event: MessageEvent<{
        id: number;
        type: 'progress' | 'done' | 'error';
        progress?: number;
        output?: ForecastOutput | null;
        message?: string;
      }>,
    ) => {
      const msg = event.data;
      if (msg.id !== id) return;
      if (msg.type === 'progress') {
        options.onProgress?.(msg.progress ?? 0);
      } else if (msg.type === 'done') {
        cleanup();
        resolve(msg.output ?? null);
      } else if (msg.type === 'error') {
        cleanup();
        reject(new Error(msg.message ?? 'Forecast worker failed.'));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || 'Forecast worker error.'));
    };

    worker.postMessage({
      id,
      points: points.map((p) => ({
        timestamp: p.timestamp instanceof Date ? p.timestamp.getTime() : new Date(p.timestamp).getTime(),
        temperature: p.temperature,
        humidity: p.humidity,
        airPressure: p.airPressure,
      })),
      horizons,
      coords: options.coords ?? null,
    });
  });
}
