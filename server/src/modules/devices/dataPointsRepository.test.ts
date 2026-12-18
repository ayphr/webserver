import { describe, expect, it } from 'bun:test';
import {
  buildDailyUploadCountsPipeline,
  buildDataPointRangeSummaryPipeline,
  selectNewestPoints,
  toDataPointRangeSummary,
} from './dataPointsRepository';

const point = (minute: number) => ({
  timestamp: new Date(Date.UTC(2026, 10, 30, 0, minute)),
  temperature: 20,
  humidity: 50,
  airPressure: 1013,
});

describe('exact device analysis reads', () => {
  it('builds a range-filtered aggregation using top and bottom instead of a full sort', () => {
    const since = new Date('2026-11-29T00:00:00.000Z');
    const pipeline = buildDataPointRangeSummaryPipeline(7, { since });
    expect(pipeline).toHaveLength(2);
    expect(pipeline[0]).toEqual({
      $match: { deviceSerial: 7, timestamp: { $gte: since } },
    });
    const group = pipeline[1]?.$group as Record<string, unknown>;
    expect(group.count).toEqual({ $sum: 1 });
    expect(group.firstReading).toEqual({
      $top: { output: '$$ROOT', sortBy: { timestamp: 1 } },
    });
    expect(group.lastReading).toEqual({
      $bottom: { output: '$$ROOT', sortBy: { timestamp: 1 } },
    });
    expect(group.temperature).toEqual({
      min: { $min: '$temperature' },
      max: { $max: '$temperature' },
      average: { $avg: '$temperature' },
    });
    expect(JSON.stringify(group)).not.toContain('$sort');
  });

  it('maps an aggregate row to exact first and last metric values', () => {
    const first = { ...point(0), deviceSerial: 7, temperature: 18 };
    const last = { ...point(30), deviceSerial: 7, temperature: 22 };
    const summary = toDataPointRangeSummary({
      count: 2,
      firstReading: first,
      lastReading: last,
      temperature: { min: 18, max: 22, average: 20 },
      humidity: { min: 50, max: 50, average: 50 },
      airPressure: { min: 1013, max: 1013, average: 1013 },
    });

    expect(summary.count).toBe(2);
    expect(summary.first).toEqual({ ...point(0), temperature: 18 });
    expect(summary.last).toEqual({ ...point(30), temperature: 22 });
    expect(summary.metrics.temperature).toEqual({
      min: 18,
      max: 22,
      average: 20,
      first: 18,
      last: 22,
    });
    expect(toDataPointRangeSummary(undefined).metrics.humidity).toBeNull();
  });

  it('selects the newest points in ascending order without sampling', () => {
    const points = [point(0), point(1), point(2), point(3)];
    expect(selectNewestPoints(points, 2)).toEqual([point(2), point(3)]);
    expect(selectNewestPoints(points, 10)).toEqual(points);
    expect(selectNewestPoints(points, 0)).toEqual([]);
    expect(points).toEqual([point(0), point(1), point(2), point(3)]);
  });
});

describe('daily upload counts', () => {
  it('groups every device upload by calendar day in the requested timezone', () => {
    const since = new Date('2026-11-24T12:00:00.000Z');
    const pipeline = buildDailyUploadCountsPipeline([7, 8], { since, timezone: 'Europe/London' });

    expect(pipeline[0]).toEqual({
      $match: {
        deviceSerial: { $in: [7, 8] },
        timestamp: { $gte: since },
      },
    });
    expect(pipeline[1]).toEqual({
      $group: {
        _id: {
          $dateToString: {
            format: '%Y-%m-%d',
            date: '$timestamp',
            timezone: 'Europe/London',
          },
        },
        count: { $sum: 1 },
      },
    });
    expect(pipeline[2]).toEqual({ $sort: { _id: 1 } });
  });
});
