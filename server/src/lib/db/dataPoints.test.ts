import { describe, expect, it } from 'bun:test';
import {
  buildDataPointRangeSummaryPipeline,
  selectNewestPoints,
} from './dataPoints';

const point = (minute: number) => ({
  timestamp: new Date(Date.UTC(2026, 10, 30, 0, minute)),
  temperature: 20,
  humidity: 50,
  airPressure: 1013,
});

describe('exact device analysis reads', () => {
  it('builds a range-filtered, sorted aggregation with exact metric stats', () => {
    const since = new Date('2026-11-29T00:00:00.000Z');
    const pipeline = buildDataPointRangeSummaryPipeline(7, { since });
    expect(pipeline[0]).toEqual({
      $match: { deviceSerial: 7, timestamp: { $gte: since } },
    });
    expect(pipeline[1]).toEqual({ $sort: { timestamp: 1 } });
    const group = pipeline[2]?.$group as Record<string, unknown>;
    expect(JSON.stringify(group)).toContain('$min');
    expect(JSON.stringify(group)).toContain('$max');
    expect(JSON.stringify(group)).toContain('$avg');
    expect(JSON.stringify(group)).toContain('$first');
    expect(JSON.stringify(group)).toContain('$last');
  });

  it('selects the newest points in ascending order without sampling', () => {
    const points = [point(0), point(1), point(2), point(3)];
    expect(selectNewestPoints(points, 2)).toEqual([point(2), point(3)]);
    expect(selectNewestPoints(points, 10)).toEqual(points);
    expect(points).toEqual([point(0), point(1), point(2), point(3)]);
  });
});
