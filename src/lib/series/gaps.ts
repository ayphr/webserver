import type { DataPoint } from '@common';
import { toDate } from '../date';

export type SeriesPoint = { x: number; y: number | null };

const DEFAULT_MAX_SEGMENT_POINTS = 350;

/**
 * Break lines wherever consecutive samples are further apart than 10x the median
 * sample interval, so real outages show up as gaps instead of straight lines.
 */
export function computeGapThreshold(points: DataPoint[]): number | undefined {
  if (points.length < 3) return undefined;
  const times = points
    .map((p) => toDate(p.timestamp).getTime())
    .sort((a, b) => a - b);
  const deltas: number[] = [];
  for (let i = 1; i < times.length; i += 1) {
    const delta = times[i] - times[i - 1];
    if (delta > 0) deltas.push(delta);
  }
  if (deltas.length === 0) return undefined;
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  return median * 10;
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
 * and decimates large contiguous segments independently so gap markers are
 * never dropped.
 */
export function buildSeriesDataWithGaps(
  sortedPoints: Array<{ time: number; point: DataPoint }>,
  getValue: (point: DataPoint) => number,
  gapThreshold: number | undefined,
  maxSegmentPoints = DEFAULT_MAX_SEGMENT_POINTS,
): SeriesPoint[] {
  const result: SeriesPoint[] = [];
  let currentSegment: Array<{ x: number; y: number }> = [];

  const flushSegment = () => {
    if (currentSegment.length === 0) return;
    const decimated = decimateSegmentLttb(currentSegment, maxSegmentPoints);
    for (const pt of decimated) {
      result.push(pt);
    }
    currentSegment = [];
  };

  for (let i = 0; i < sortedPoints.length; i += 1) {
    const { time, point } = sortedPoints[i];
    if (i > 0 && gapThreshold !== undefined) {
      const prevTime = sortedPoints[i - 1].time;
      if (time - prevTime > gapThreshold) {
        flushSegment();
        result.push({ x: prevTime + (time - prevTime) / 2, y: null });
      }
    }
    const y = getValue(point);
    if (Number.isFinite(y)) {
      currentSegment.push({ x: time, y });
    } else {
      flushSegment();
      result.push({ x: time, y: null });
    }
  }

  flushSegment();
  return result;
}
