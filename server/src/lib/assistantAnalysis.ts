import type { DataPoint, NormalizedAssistantToolInput } from '@common';
import type { DataPointRangeSummary } from './db';
import { resolveDeviceTimeRange } from './deviceDataService';

const METRICS = ['temperature', 'humidity', 'airPressure'] as const;
type Metric = (typeof METRICS)[number];

export const ASSISTANT_ANALYSIS_SAMPLE_LIMIT = 5000;

/** Resolves a device by name or serial without falling back to an arbitrary device. */
export const selectAssistantDevice = <T extends { serial: number; name?: string }>(
  devices: T[],
  deviceId?: string,
): T => {
  if (deviceId) {
    const match = devices.find(
      (device) =>
        String(device.serial) === deviceId ||
        device.name?.toLowerCase() === deviceId.toLowerCase(),
    );
    if (!match) throw new Error(`Device not found: ${deviceId}`);
    return match;
  }
  if (devices.length === 0) throw new Error('No devices are linked to your account');
  if (devices.length > 1) {
    throw new Error(
      `Several devices match; name one of: ${devices.map((device) => device.name ?? String(device.serial)).join(', ')}`,
    );
  }
  return devices[0]!;
};

/** Keeps assistant reads inside the authenticated user's team scope. */
export const assertDeviceInScope = <T extends { teamId: string }>(
  device: T,
  scopeUuid: string,
): T => {
  if (device.teamId !== scopeUuid) throw new Error('Device is outside your team scope');
  return device;
};

/** Resolves explicit bounds, a half-specified window, or a named period. */
export const resolveAssistantWindow = (
  input: Pick<NormalizedAssistantToolInput, 'period' | 'from' | 'to' | 'hours'>,
  now = Date.now(),
): { since?: Date; until?: Date; period: string } => {
  const { period, from, to } = input;
  if (from && to) return { ...resolveDeviceTimeRange(period, from, to, now), period };
  if (from) {
    return {
      ...resolveDeviceTimeRange(period, from, new Date(now).toISOString(), now),
      period,
    };
  }

  const base = resolveDeviceTimeRange(period, undefined, undefined, now);
  if (period === '24h' && input.hours !== 24 && base.since) {
    base.since = new Date(now - input.hours * 60 * 60 * 1000);
  }
  if (!to) return { ...base, period };

  const fromForTo = base.since
    ? new Date(Date.parse(to) - (now - base.since.getTime())).toISOString()
    : undefined;
  return { ...resolveDeviceTimeRange(period, fromForTo, to, now), period };
};

const round = (value: number, digits = 3): number => Number(value.toFixed(digits));

const percentChange = (value: number, baseline: number): number | null =>
  baseline === 0 ? null : round(((value - baseline) / baseline) * 100);

/** Reports window length in hours, or undefined when either bound is unknown. */
export const windowHours = ({ since, until }: { since?: Date; until?: Date }): number | undefined =>
  since && until
    ? Math.round(((until.getTime() - since.getTime()) / 3_600_000) * 100) / 100
    : undefined;

export const addMetricChanges = (
  summary: DataPointRangeSummary,
): DataPointRangeSummary & {
  changes: Record<Metric, { change: number; changePercent: number | null } | null>;
} => {
  const changes = Object.fromEntries(
    METRICS.map((metric) => {
      const stats = summary.metrics[metric];
      if (!stats) return [metric, null];
      return [metric, {
        change: round(stats.last - stats.first),
        changePercent: percentChange(stats.last, stats.first),
      }];
    }),
  ) as Record<Metric, { change: number; changePercent: number | null } | null>;
  return { ...summary, changes };
};

type MetricDifference = { difference: number; differencePercent: number | null } | null;

export const compareMetricSummaries = (
  a: DataPointRangeSummary,
  b: DataPointRangeSummary,
): Record<Metric, { average: MetricDifference; last: MetricDifference } | null> => {
  const compareValue = (value: number | undefined, baseline: number | undefined) => {
    if (value === undefined || baseline === undefined) return null;
    return { difference: round(value - baseline), differencePercent: percentChange(value, baseline) };
  };
  return Object.fromEntries(
    METRICS.map((metric) => {
      const left = a.metrics[metric];
      const right = b.metrics[metric];
      if (!left || !right) return [metric, null];
      return [metric, {
        average: compareValue(left.average, right.average),
        last: compareValue(left.last, right.last),
      }];
    }),
  ) as Record<Metric, { average: MetricDifference; last: MetricDifference } | null>;
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
};

/** Flags readings that deviate from a robust rolling baseline. */
export const findMetricAnomalies = (
  points: DataPoint[],
): Array<{ timestamp: string; metric: string; value: number; score: number }> => {
  const anomalies: Array<{ timestamp: string; metric: string; value: number; score: number }> = [];
  const minimumHistory = 20;
  const lookback = 50;

  points.forEach((point, index) => {
    if (index < minimumHistory) return;
    const history = points.slice(Math.max(0, index - lookback), index);
    METRICS.forEach((metric) => {
      const current = point[metric];
      if (typeof current !== 'number' || !Number.isFinite(current)) return;
      const historyValues = history
        .map((item) => item[metric])
        .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
      if (historyValues.length < minimumHistory) return;
      const baseline = median(historyValues);
      const mad = median(historyValues.map((value) => Math.abs(value - baseline)));
      if (mad === 0) return;
      const score = (current - baseline) / (1.4826 * mad);
      if (Math.abs(score) >= 3.5) {
        anomalies.push({
          timestamp: point.timestamp.toISOString(),
          metric,
          value: current,
          score: round(score, 2),
        });
      }
    });
  });

  return anomalies
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
    .slice(0, 20);
};

/** Returns reporting gaps and coverage over the observed window. */
export const findReportingGaps = (
  points: DataPoint[],
  gapMinutes: number,
): {
  gaps: Array<{ from: string; to: string; durationMs: number }>;
  longestGapMs: number;
  coveragePercent: number;
} => {
  const ordered = [...points].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  if (ordered.length < 2) return { gaps: [], longestGapMs: 0, coveragePercent: 0 };

  const thresholdMs = gapMinutes * 60 * 1000;
  const gaps: Array<{ from: string; to: string; durationMs: number }> = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]!;
    const current = ordered[index]!;
    const durationMs = current.timestamp.getTime() - previous.timestamp.getTime();
    if (durationMs > thresholdMs) {
      gaps.push({
        from: previous.timestamp.toISOString(),
        to: current.timestamp.toISOString(),
        durationMs,
      });
    }
  }

  const elapsed = ordered[ordered.length - 1]!.timestamp.getTime() - ordered[0]!.timestamp.getTime();
  const reported = gaps.reduce((total, gap) => total + gap.durationMs, 0);
  const coveragePercent = elapsed > 0
    ? Math.min(100, Math.max(0, round(100 * (1 - reported / elapsed), 1)))
    : 0;

  return {
    gaps,
    longestGapMs: gaps.reduce((longest, gap) => Math.max(longest, gap.durationMs), 0),
    coveragePercent,
  };
};
