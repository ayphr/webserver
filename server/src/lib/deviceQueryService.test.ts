import { describe, expect, test } from 'bun:test';
import { createDeviceQueryPlan } from './deviceQueryService';

describe('device query service', () => {
  const features = {
    queryComputeUnitLimit: 150,
    queryCostCredits: 0,
    boostedQueryCostCredits: 0.5,
  };

  test('normalizes valid SQL queries and makes standard queries free', () => {
    const plan = createDeviceQueryPlan('  SELECT * FROM readings WHERE temperature > 20;  ', 10, features);
    expect(plan.query).toBe('SELECT * FROM readings WHERE temperature > 20');
    expect(plan.computeUnits).toBeGreaterThan(0);
    expect(plan.creditCost).toBe(0);
  });

  test('rejects empty and over-limit queries', () => {
    expect(() => createDeviceQueryPlan(' ', 10, features)).toThrow('query is required');
    expect(() => createDeviceQueryPlan('x'.repeat(10_001), 10, features)).toThrow('characters or fewer');
  });

  test('rejects non-SELECT and unauthorized tables', () => {
    expect(() => createDeviceQueryPlan('DELETE FROM readings', 10, features))
      .toThrow(/SELECT/);
    expect(() => createDeviceQueryPlan('SELECT * FROM users', 10, features))
      .toThrow(/readings/);
  });

  test('requires boost mode for heavy SQL clauses', () => {
    const query = 'SELECT device, AVG(temperature) FROM readings GROUP BY device';
    expect(() => createDeviceQueryPlan(query, 10, features))
      .toThrow(/boost-only features: GROUP BY/);
    expect(createDeviceQueryPlan(query, 10, features, 'boost').type).toBe('boost');
  });

  test('allows sorting and arithmetic in standard mode', () => {
    const query = 'SELECT timestamp, (temperature * 1.8) + 32 AS temp_f FROM readings ORDER BY timestamp DESC';
    expect(createDeviceQueryPlan(query, 10, features).type).toBe('standard');
  });

  test('charges boost queries at the boosted plan rate while standard is free', () => {
    const standard = createDeviceQueryPlan('SELECT * FROM readings WHERE temperature > 20', 1000, features);
    const boost = createDeviceQueryPlan('SELECT * FROM readings WHERE temperature > 20', 1000, features, 'boost');

    expect(standard.type).toBe('standard');
    expect(standard.creditRate).toBe(0);
    expect(standard.creditCost).toBe(0);
    expect(boost.type).toBe('boost');
    expect(boost.creditRate).toBe(0.5);
    expect(boost.creditCost).toBeCloseTo(Math.max(0.1, boost.computeUnits * 0.5));
    expect(boost.computeUnits).toBe(standard.computeUnits);
  });
});
