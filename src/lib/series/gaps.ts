import type { DataPoint } from '@common';
import { toDate } from '../date';

export type SeriesPoint = { x: number; y: number | null };

const DEFAULT_MAX_TOTAL_POINTS = 350;

/**
 * Break lines wherever consecutive samples are further apart than 10x the median
 * sample interval, so real outages show up as gaps instead of straight lines.
 */
export function computeGapThresholdFromSorted(
  sortedPoints: ReadonlyArray<{ time: number }>,
): number | undefined {
  if (sortedPoints.length < 3) return undefined;
  const deltas: number[] = [];
  for (let i = 1; i < sortedPoints.length; i += 1) {
    const delta = sortedPoints[i].time - sortedPoints[i - 1].time;
    if (delta > 0) deltas.push(delta);
  }
  if (deltas.length === 0) return undefined;
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  return median * 10;
}

export function computeGapThreshold(points: DataPoint[]): number | undefined {
  if (points.length < 3) return undefined;
  const sortedTimes = points
    .map((p) => ({ time: toDate(p.timestamp).getTime() }))
    .sort((a, b) => a.time - b.time);
  return computeGapThresholdFromSorted(sortedTimes);
}

/**
 * Downsamples a single contiguous non-null segment using Largest-Triangle-Three-Buckets
 * while preserving the first and last point.
 */
function decimateSegmentLttb(
  segment: Array<{ x: number; y: number }>,
  maxPoints: number,
): Array<{ x: number; y: number }> {
  if (segment.length <= maxPoints || maxPoints < 3) return segment;

  const sampled: Array<{ x: number; y: number }> = [segment[0]];
  const bucketWidth = (segment.length - 2) / (maxPoints - 2);
  let a = 0;

  for (let i = 0; i < maxPoints - 2; i += 1) {
    const avgStart = Math.floor((i + 1) * bucketWidth) + 1;
    const avgEnd = Math.min(Math.floor((i + 2) * bucketWidth) + 1, segment.length);
    let avgX = 0;
    let avgY = 0;
    const avgCount = avgEnd - avgStart;
    for (let j = avgStart; j < avgEnd; j += 1) {
      avgX += segment[j].x;
      avgY += segment[j].y;
    }
    avgX /= avgCount;
    avgY /= avgCount;

    const rangeStart = Math.floor(i * bucketWidth) + 1;
    const rangeEnd = Math.min(Math.floor((i + 1) * bucketWidth) + 1, segment.length - 1);
    const pointAx = segment[a].x;
    const pointAy = segment[a].y;
    let maxArea = -1;
    let maxPoint = segment[rangeStart];
    let nextA = rangeStart;

    for (let j = rangeStart; j < rangeEnd; j += 1) {
      const area = Math.abs(
        (pointAx - avgX) * (segment[j].y - pointAy) -
          (pointAx - segment[j].x) * (avgY - pointAy),
      );
      if (area > maxArea) {
        maxArea = area;
        maxPoint = segment[j];
        nextA = j;
      }
    }

    sampled.push(maxPoint);
    a = nextA;
  }

  sampled.push(segment[segment.length - 1]);
  return sampled;
}

/**
 * Inserts explicit null break points wherever consecutive samples exceed
 * gapThreshold so Chart.js leaves a visual gap instead of connecting them,
 * and decimates contiguous segments proportionally so both gap markers and
 * total point budgets are preserved.
 */
export function buildSeriesDataWithGaps(
  sortedPoints: ReadonlyArray<{ time: number; point: DataPoint }>,
  getValue: (point: DataPoint) => number | null,
  gapThreshold: number | undefined,
  maxTotalPoints = DEFAULT_MAX_TOTAL_POINTS,
): SeriesPoint[] {
  type Segment = Array<{ x: number; y: number }>;
  const items: Array<{ kind: 'segment'; points: Segment } | { kind: 'break'; point: SeriesPoint }> = [];
  let currentSegment: Segment = [];
  let totalFinitePoints = 0;

  const flushSegment = () => {
    if (currentSegment.length === 0) return;
    items.push({ kind: 'segment', points: currentSegment });
    currentSegment = [];
  };

  for (let i = 0; i < sortedPoints.length; i += 1) {
    const { time, point } = sortedPoints[i];
    if (i > 0 && gapThreshold !== undefined) {
      const prevTime = sortedPoints[i - 1].time;
      if (time - prevTime > gapThreshold) {
        flushSegment();
        items.push({ kind: 'break', point: { x: prevTime + (time - prevTime) / 2, y: null } });
      }
    }
    const y = getValue(point);
    if (typeof y === 'number' && Number.isFinite(y)) {
      currentSegment.push({ x: time, y });
      totalFinitePoints += 1;
    } else {
      flushSegment();
      items.push({ kind: 'break', point: { x: time, y: null } });
    }
  }
  flushSegment();

  const needsDecimation = totalFinitePoints > maxTotalPoints;
  const result: SeriesPoint[] = [];

  for (const item of items) {
    if (item.kind === 'break') {
      result.push(item.point);
      continue;
    }
    const budget = needsDecimation
      ? Math.max(2, Math.round(maxTotalPoints * (item.points.length / totalFinitePoints)))
      : item.points.length;
    const decimated = decimateSegmentLttb(item.points, budget);
    for (const pt of decimated) {
      result.push(pt);
    }
  }

  return result;
}
