import { describe, expect, it } from 'bun:test';
import {
  estimateQueryComputeUnits,
  evaluateQuery,
  formatBoostRequiredMessage,
  formatTql,
  getQueryBoostRequiredSteps,
  parseQuery,
  validateQuery,
  type TelemetryPoint,
} from './index';

interface SensorData extends TelemetryPoint {
  tempC: number;
  humidity?: number | null;
  status?: string;
  pressure?: number;
  targetTemp?: number;
  device?: {
    model: string;
    battery: number;
  };
}

const mockDataset: SensorData[] = [
  {
    timestamp: 1700000000000,
    tempC: 20.0,
    humidity: 50,
    status: 'ACTIVE',
    pressure: 1013,
    targetTemp: 21.0,
    device: { model: 'ESP32-PRO', battery: 95 },
  },
  {
    timestamp: 1700000060000,
    tempC: 22.0,
    humidity: 55,
    status: 'ACTIVE',
    pressure: 1012,
    targetTemp: 21.0,
    device: { model: 'ESP32-PRO', battery: 90 },
  },
  {
    timestamp: 1700000120000,
    tempC: 25.5,
    humidity: 60,
    status: 'WARN_HIGH_TEMP',
    pressure: 1010,
    targetTemp: 21.0,
    device: { model: 'ESP32-LITE', battery: 80 },
  },
  {
    timestamp: 1700000180000,
    tempC: 30.0,
    humidity: null,
    status: 'CRITICAL',
    pressure: 1008,
    targetTemp: 21.0,
    device: { model: 'ESP32-LITE', battery: 40 },
  },
  {
    timestamp: 1700000240000,
    tempC: 18.0,
    humidity: 45,
    status: 'ACTIVE',
    pressure: 1015,
    targetTemp: 20.0,
    device: { model: 'ESP32-PRO', battery: 30 },
  },
];

type QueryRow = SensorData & Record<string, unknown>;

function evaluateRows(query: string): QueryRow[] {
  return evaluateQuery<SensorData>(query, mockDataset) as unknown as QueryRow[];
}

describe('TQL Query Engine', () => {
  describe('Query Roots & Actions', () => {
    it('findAll returns matching array of points', () => {
      const q = 'findAll(p -> {p.tempC > 21})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(3);
      expect(results.map((r: SensorData) => r.tempC)).toEqual([22.0, 25.5, 30.0]);
    });

    it('findFirst returns first matching point', () => {
      const q = 'findFirst(p -> {p.status == "ACTIVE"})';
      const res = evaluateQuery<SensorData>(q, mockDataset);
      expect(res).not.toBeNull();
      expect(res.tempC).toBe(20.0);
    });

    it('findLast returns last matching point', () => {
      const q = 'findLast(p -> {p.status == "ACTIVE"})';
      const res = evaluateQuery<SensorData>(q, mockDataset);
      expect(res).not.toBeNull();
      expect(res.tempC).toBe(18.0);
    });

    it('count returns number of matches', () => {
      const q = 'count(p -> {p.tempC >= 22})';
      const count = evaluateQuery<SensorData>(q, mockDataset);
      expect(count).toBe(3);
    });

    it('exists returns boolean', () => {
      expect(evaluateQuery<SensorData>('exists(p -> {p.status == "CRITICAL"})', mockDataset)).toBe(true);
      expect(evaluateQuery<SensorData>('exists(p -> {p.tempC > 100})', mockDataset)).toBe(false);
    });
  });

  describe('Comparisons & Conditions', () => {
    it('handles standard comparisons and nested fields', () => {
      const q = 'findAll(p -> {p.device.battery >= 90})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(2);
    });

    it('handles field-to-field comparisons', () => {
      const q = 'findAll(p -> {p.tempC > p.targetTemp})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(3); // 22.0 > 21, 25.5 > 21, 30.0 > 21
    });

    it('handles absolute tolerance', () => {
      const q = 'findAll(p -> {p.tempC ~1~= 21})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(2); // 20.0 and 22.0 are within [20, 22]
    });

    it('handles percentage tolerance', () => {
      const q = 'findAll(p -> {p.tempC ~10%~= 20})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(3); // 20.0, 22.0, and 18.0 are all within [18, 22]
    });

    it('handles tolerance with dynamic setpoint field', () => {
      const q = 'findAll(p -> {p.tempC ~1~= p.targetTemp})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(2); // 20.0 ~1~= 21 and 22.0 ~1~= 21
    });

    it('handles set membership in and not in', () => {
      const qIn = 'findAll(p -> {p.status in ["WARN_HIGH_TEMP", "CRITICAL"]})';
      expect(evaluateQuery<SensorData>(qIn, mockDataset).length).toBe(2);

      const qNotIn = 'findAll(p -> {p.status not in ["ACTIVE"]})';
      expect(evaluateQuery<SensorData>(qNotIn, mockDataset).length).toBe(2);
    });

    it('handles between range condition', () => {
      const q = 'findAll(p -> {p.tempC between 21 and 26})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(2); // 22.0 and 25.5
    });

    it('handles null and presence checks', () => {
      const qNull = 'findAll(p -> {p.humidity is null})';
      expect(evaluateQuery<SensorData>(qNull, mockDataset).length).toBe(1);

      const qNotNull = 'findAll(p -> {p.humidity is not null})';
      expect(evaluateQuery<SensorData>(qNotNull, mockDataset).length).toBe(4);

      const qPresent = 'findAll(p -> {p.pressure exists})';
      expect(evaluateQuery<SensorData>(qPresent, mockDataset).length).toBe(5);
    });

    it('handles string pattern matching', () => {
      const qContains = 'findAll(p -> {p.status contains "WARN"})';
      expect(evaluateQuery<SensorData>(qContains, mockDataset).length).toBe(1);

      const qStarts = 'findAll(p -> {p.device.model startsWith "ESP32-PRO"})';
      expect(evaluateQuery<SensorData>(qStarts, mockDataset).length).toBe(3);

      const qEnds = 'findAll(p -> {p.device.model endsWith "LITE"})';
      expect(evaluateQuery<SensorData>(qEnds, mockDataset).length).toBe(2);

      const qRegex = 'findAll(p -> {p.status =~ "^(WARN|CRITICAL)"})';
      expect(evaluateQuery<SensorData>(qRegex, mockDataset).length).toBe(2);
    });

    it('handles logical NOT, AND, OR, and parentheses grouping', () => {
      const q = 'findAll(p -> !{p.status == "ACTIVE"} & ({p.device.battery < 50} | {p.tempC > 28}))';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(1);
      expect(results[0].status).toBe('CRITICAL');
    });
  });

  describe('Lambda-prefixed field references', () => {
    it('resolves standard comparisons prefixed with the lambda variable', () => {
      const q = 'findAll(p -> {p.tempC > 21})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(3);
      expect(results.map((r: SensorData) => r.tempC)).toEqual([22.0, 25.5, 30.0]);
    });

    it('resolves nested paths prefixed with the lambda variable', () => {
      const q = 'findAll(p -> {p.device.battery >= 90})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(2);
    });

    it('supports prefixed field-to-field comparisons', () => {
      const q = 'findAll(p -> {p.tempC > p.targetTemp})';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(3);
    });

    it('supports prefixed tolerance and dynamic center fields', () => {
      const absolute = evaluateQuery<SensorData>('findAll(p -> {p.tempC ~1~= 21})', mockDataset);
      expect(absolute.length).toBe(2);

      const dynamic = evaluateQuery<SensorData>('findAll(p -> {p.tempC ~1~= p.targetTemp})', mockDataset);
      expect(dynamic.length).toBe(2);
    });

    it('supports prefixed set, range, null, presence, and string conditions', () => {
      expect(evaluateQuery<SensorData>('findAll(p -> {p.status in ["WARN_HIGH_TEMP", "CRITICAL"]})', mockDataset).length).toBe(2);
      expect(evaluateQuery<SensorData>('findAll(p -> {p.tempC between 21 and 26})', mockDataset).length).toBe(2);
      expect(evaluateQuery<SensorData>('findAll(p -> {p.humidity is null})', mockDataset).length).toBe(1);
      expect(evaluateQuery<SensorData>('findAll(p -> {p.pressure exists})', mockDataset).length).toBe(5);
      expect(evaluateQuery<SensorData>('findAll(p -> {p.device.model startsWith "ESP32-PRO"})', mockDataset).length).toBe(3);
      expect(evaluateQuery<SensorData>('findAll(p -> {p.status =~ "^(WARN|CRITICAL)"})', mockDataset).length).toBe(2);
    });

    it('supports custom lambda variable names', () => {
      const q = 'findAll(pt -> {pt.tempC > 21})';
      expect(evaluateQuery<SensorData>(q, mockDataset).length).toBe(3);

      const qReading = 'findLast(reading -> {reading.humidity is null})';
      const res = evaluateQuery<SensorData>(qReading, mockDataset);
      expect(res).not.toBeNull();
      expect(res.tempC).toBe(30.0);
    });

    it('rejects bare field references and mixed styles', () => {
      expect(() => evaluateQuery<SensorData>('findAll(p -> {tempC > 21})', mockDataset))
        .toThrow(/must include the lambda variable/);
      expect(() => evaluateQuery<SensorData>('findAll(p -> {p.tempC > targetTemp})', mockDataset))
        .toThrow(/must include the lambda variable/);
      expect(() => evaluateQuery<SensorData>('findAll(p -> {tempC > p.targetTemp})', mockDataset))
        .toThrow(/must include the lambda variable/);
      expect(validateQuery('findAll(p -> {temperature > 20})').valid).toBe(false);
    });

    it('resolves prefixed fields in logical and negated expressions', () => {
      const q = 'findAll(p -> !{p.status == "ACTIVE"} & ({p.device.battery < 50} | {p.tempC > 28}))';
      const results = evaluateQuery<SensorData>(q, mockDataset);
      expect(results.length).toBe(1);
      expect(results[0].status).toBe('CRITICAL');
    });

    it('resolves prefixed fields in pipeline filter steps', () => {
      const q = 'findAll(p -> {p.tempC > 0}) then filter(q -> {q.tempC > 21})';
      expect(evaluateQuery<SensorData>(q, mockDataset).length).toBe(3);
    });
  });

  describe('Pipeline Operations', () => {
    it('sorts ascending and descending', () => {
      const qAsc = 'findAll(p -> {p.tempC > 0}) then sortAscending(p -> { p.tempC })';
      const resAsc = evaluateQuery<SensorData>(qAsc, mockDataset);
      expect(resAsc[0].tempC).toBe(18.0);
      expect(resAsc[resAsc.length - 1].tempC).toBe(30.0);

      const qDesc = 'findAll(p -> {p.tempC > 0}) then sortDescending(p -> { p.tempC })';
      const resDesc = evaluateQuery<SensorData>(qDesc, mockDataset);
      expect(resDesc[0].tempC).toBe(30.0);
    });

    it('supports limit, offset, and head/tail pagination', () => {
      const q1 = 'findAll(p -> {p.tempC > 0}) then limit(2)';
      expect(evaluateQuery(q1, mockDataset).length).toBe(2);

      const q2 = 'findAll(p -> {p.tempC > 0}) then offset(3) then limit(2)';
      expect(evaluateQuery(q2, mockDataset).length).toBe(2);

      const q3 = 'findAll(p -> {p.tempC > 0}) then head(1)';
      expect(evaluateQuery(q3, mockDataset)[0].tempC).toBe(20.0);

      const q4 = 'findAll(p -> {p.tempC > 0}) then tail(1)';
      expect(evaluateQuery(q4, mockDataset)[0].tempC).toBe(18.0);
    });

    it('projects fields with select and omit', () => {
      const qSelect = 'findAll(p -> {p.tempC > 0}) then select(p -> { p.tempC }, p -> { p.status })';
      const resSelect = evaluateRows(qSelect);
      expect(resSelect[0]).toEqual({
        timestamp: 1700000000000,
        tempC: 20.0,
        status: 'ACTIVE',
      });

      const qOmit = 'findAll(p -> {p.tempC > 0}) then omit(p -> { p.device }, p -> { p.pressure }, p -> { p.targetTemp })';
      const resOmit = evaluateRows(qOmit);
      expect(resOmit[0].device).toBeUndefined();
      expect(resOmit[0].tempC).toBe(20.0);
    });

    it('renames properties with rename', () => {
      const q = 'findAll(p -> {p.tempC == 20.0}) then rename(p -> { p.tempC }, p -> { p.celsius })';
      const res = evaluateRows(q);
      expect(res[0].celsius).toBe(20.0);
      expect(res[0].tempC).toBeUndefined();
    });

    it('fills missing values and clamps numeric boundaries', () => {
      const qFill = 'findAll(p -> {p.tempC > 0}) then fill(p -> { p.humidity }, 0)';
      const resFill = evaluateRows(qFill);
      expect(resFill[3].humidity).toBe(0);

      const qClamp = 'findAll(p -> {p.tempC > 0}) then clamp(p -> { p.tempC }, 20.0, 25.0)';
      const resClamp = evaluateRows(qClamp);
      expect(resClamp.map((r) => r.tempC)).toEqual([20.0, 22.0, 25.0, 25.0, 20.0]);
    });

    it('evaluates safe arithmetic with compute', () => {
      const q = 'findAll(p -> {p.tempC > 0}) then compute(p -> { p.tempF }, (p.tempC * 1.8) + 32)';
      const res = evaluateRows(q);
      expect(res[0].tempF).toBeCloseTo(68.0);
      expect(res[1].tempF).toBeCloseTo(71.6);

      const customVar = 'findAll(p -> {p.tempC > 0}) then compute(pt -> { pt.tempF }, (pt.tempC * 1.8) + 32)';
      expect(evaluateRows(customVar)[0].tempF).toBeCloseTo(68.0);
    });

    it('rejects bare field references after the query root', () => {
      expect(() => evaluateQuery('findAll(p -> {p.tempC > 0}) then sortDescending(tempC)', mockDataset))
        .toThrow(/must use a selector/);
      expect(() => evaluateQuery('findAll(p -> {p.tempC > 0}) then avg(tempC)', mockDataset))
        .toThrow(/must use a selector/);
      expect(() => evaluateQuery('findAll(p -> {p.tempC > 0}) then compute(p -> { p.tempF }, tempC + 1)', mockDataset))
        .toThrow(/must include the lambda variable/);
      expect(validateQuery('findAll() then select(tempC)').valid).toBe(false);
    });

    it('computes rolling movingAverage', () => {
      const q = 'findAll(p -> {p.tempC > 0}) then movingAverage(p -> { p.tempC }, 2, p -> { p.rollAvg })';
      const res = evaluateRows(q);
      expect(res[0].rollAvg).toBe(20.0);
      expect(res[1].rollAvg).toBe(21.0); // (20 + 22) / 2
      expect(res[2].rollAvg).toBe(23.75); // (22 + 25.5) / 2
    });

    it('computes diff and rate of change', () => {
      const qDiff = 'findAll(p -> {p.tempC > 0}) then diff(p -> { p.tempC }, p -> { p.deltaTemp })';
      const resDiff = evaluateRows(qDiff);
      expect(resDiff[0].deltaTemp).toBe(0);
      expect(resDiff[1].deltaTemp).toBe(2.0); // 22 - 20

      const qRate = 'findAll(p -> {p.tempC > 0}) then rate(p -> { p.tempC }, p -> { p.tempRate })';
      const resRate = evaluateRows(qRate);
      // delta 2.0 over 60 seconds = 2/60 = 0.0333 °C/sec
      expect(resRate[1].tempRate).toBeCloseTo(2 / 60);
    });

    it('aggregates with avg, min, max, sum, median, stddev', () => {
      const qAvg = 'findAll(p -> {p.tempC > 0}) then avg(p -> { p.tempC })';
      expect(evaluateQuery(qAvg, mockDataset)).toBeCloseTo(23.1);

      const qMin = 'findAll(p -> {p.tempC > 0}) then min(p -> { p.tempC })';
      expect(evaluateQuery(qMin, mockDataset)).toBe(18.0);

      const qMax = 'findAll(p -> {p.tempC > 0}) then max(p -> { p.tempC })';
      expect(evaluateQuery(qMax, mockDataset)).toBe(30.0);

      const qSum = 'findAll(p -> {p.tempC > 0}) then sum(p -> { p.tempC })';
      expect(evaluateQuery(qSum, mockDataset)).toBeCloseTo(115.5);
    });

    it('generates complete statistical summary with summary()', () => {
      const q = 'findAll(p -> {p.tempC > 0}) then summary(p -> { p.tempC }, p -> { p.pressure })';
      const res = evaluateQuery<SensorData>(q, mockDataset) as unknown as {
        count: number;
        fields: Record<string, { count: number; min: number; max: number; avg: number }>;
      };
      expect(res.count).toBe(5);
      expect(res.fields.tempC.min).toBe(18.0);
      expect(res.fields.tempC.max).toBe(30.0);
      expect(res.fields.tempC.avg).toBeCloseTo(23.1);
      expect(res.fields.pressure.count).toBe(5);
    });

    it('groups by field using groupBy', () => {
      const q = 'findAll(p -> {p.tempC > 0}) then groupBy(p -> { p.status })';
      const groups = evaluateQuery<SensorData>(q, mockDataset) as unknown as Record<string, SensorData[]>;
      expect(Object.keys(groups).sort()).toEqual(['ACTIVE', 'CRITICAL', 'WARN_HIGH_TEMP']);
      expect(groups.ACTIVE.length).toBe(3);
    });

    it('resamples into time buckets', () => {
      const q = 'findAll(p -> {p.tempC > 0}) then resample("2m", "avg", p -> { p.tempC })';
      const res = evaluateRows(q);
      expect(res.length).toBeGreaterThan(0);
      expect(typeof res[0].timestamp).toBe('number');
      expect(typeof res[0].tempC).toBe('number');
    });
  });

  describe('Empty query roots', () => {
    it('treats missing arguments as no filter', () => {
      expect(evaluateRows('findAll()')).toHaveLength(mockDataset.length);
      expect(evaluateRows('select()')).toHaveLength(mockDataset.length);
      expect(evaluateQuery('findFirst()', mockDataset)).toEqual(mockDataset[0]);
      expect(evaluateQuery('findLast()', mockDataset)).toEqual(mockDataset[mockDataset.length - 1]);
      expect(evaluateQuery('count()', mockDataset)).toBe(mockDataset.length);
      expect(evaluateQuery('exists()', mockDataset)).toBe(true);
    });

    it('supports pipelines after an empty root', () => {
      expect(evaluateRows('findAll() then limit(2)')).toHaveLength(2);
      expect(validateQuery('findAll() then sortDescending(p -> { p.timestamp })').valid).toBe(true);
    });
  });

  describe('Validation & AST Parsing', () => {
    it('validates correct and incorrect queries', () => {
      expect(validateQuery('findAll(p -> {p.tempC < 25})').valid).toBe(true);
      expect(validateQuery('findFirst(p -> {p.status == "ACTIVE"}) then limit(1)').valid).toBe(true);
      expect(validateQuery('invalid query here').valid).toBe(false);
      expect(validateQuery('findAll(p -> {p.tempC < })').valid).toBe(false);
    });

    it('parses AST properly', () => {
      const ast = parseQuery('findAll(pt -> {pt.tempC ~0.5~= 22} & !{pt.status == "OFFLINE"}) then sortDescending(p -> { p.timestamp }) then limit(10)');
      expect(ast.action).toBe('findAll');
      expect(ast.varName).toBe('pt');
      expect(ast.filter?.type).toBe('logical');
      expect(ast.pipeline.length).toBe(2);
      expect(ast.pipeline[0].type).toBe('sortDescending');
      expect(ast.pipeline[1].type).toBe('limit');
    });
  });

  describe('Compute unit estimation', () => {
    it('returns a breakdown for a valid query', () => {
      const estimate = estimateQueryComputeUnits('findAll(p -> {p.tempC > 20})');
      expect(estimate.units).toBeGreaterThan(0);
      expect(estimate.parts[0]?.label).toBe('Scan dataset');
      expect(estimate.parts.some((part) => part.label === 'Filter conditions')).toBe(true);
      expect(estimate.parts.reduce((sum, part) => sum + part.units, 0)).toBeCloseTo(estimate.units);
    });

    it('floors tiny datasets at 0.1 compute units', () => {
      const estimate = estimateQueryComputeUnits('findFirst(p -> {p.tempC > 20})', 1);
      expect(estimate.units).toBe(0.1);
    });

    it('charges more for expensive pipeline operations', () => {
      const filtered = estimateQueryComputeUnits('findAll(p -> {p.tempC > 20})');
      const sorted = estimateQueryComputeUnits(
        'findAll(p -> {p.tempC > 20}) then sortDescending(p -> { p.timestamp })',
      );
      const resampled = estimateQueryComputeUnits(
        'findAll(p -> {p.tempC > 20}) then resample("1h", "avg", p -> { p.tempC })',
      );

      expect(sorted.units).toBeGreaterThan(filtered.units);
      expect(resampled.units).toBeGreaterThan(sorted.units);
      expect(sorted.parts.some((part) => part.label === 'sortDescending')).toBe(true);
      expect(resampled.parts.some((part) => part.label === 'resample')).toBe(true);
    });

    it('charges more for heavier filter conditions', () => {
      const simple = estimateQueryComputeUnits('findAll(p -> {p.tempC > 20})');
      const complex = estimateQueryComputeUnits(
        'findAll(p -> {p.tempC > 20} & {p.status == "ACTIVE"} & {p.tempC between 0 and 30})',
      );
      expect(complex.units).toBeGreaterThan(simple.units);
    });

    it('rejects invalid queries', () => {
      expect(() => estimateQueryComputeUnits('not a query')).toThrow();
    });
  });

  describe('TQL formatter', () => {
    it('puts each pipeline step on its own line', () => {
      const formatted = formatTql(
        'findAll(p -> {p.tempC > 20}) then sortDescending(p -> {p.timestamp}) then limit(100)',
      );
      expect(formatted).toBe(
        'findAll(p -> { p.tempC > 20 })\n  then sortDescending(p -> { p.timestamp })\n  then limit(100)',
      );
    });

    it('preserves selectors, aliases, literals, and meaning', () => {
      const query = 'findAll(p -> {p.status in ["ACTIVE", "WARN_HIGH_TEMP"]} | {p.tempC ~2%~= 21})'
        + ' then project(p -> {p.tempC}, p -> {p.status})'
        + ' then compute(pt -> {pt.fahrenheit}, (pt.tempC * 1.8) + 32)';
      const formatted = formatTql(query);

      expect(formatted).toContain('in ["ACTIVE", "WARN_HIGH_TEMP"]');
      expect(formatted).toContain('~2%~=');
      expect(formatted).toContain('project(p -> { p.tempC }, p -> { p.status })');
      expect(formatted).toContain('compute(pt -> { pt.fahrenheit }, (pt.tempC * 1.8) + 32)');
      expect(formatTql(formatted)).toBe(formatted);
      expect(evaluateQuery(formatted, mockDataset)).toEqual(evaluateQuery(query, mockDataset));
    });

    it('keeps comments in place', () => {
      const formatted = formatTql('findAll(p -> {p.tempC > 20}) // warm only\n  then limit(10)');
      expect(formatted).toBe('findAll(p -> { p.tempC > 20 })\n  // warm only\n  then limit(10)');
    });

    it('returns an empty string for empty input', () => {
      expect(formatTql('   ')).toBe('');
    });
  });

  describe('TQL boost requirements', () => {
    it('flags only heavy processing steps', () => {
      expect(getQueryBoostRequiredSteps(
        'findAll() then sortDescending(p -> { p.timestamp }) then limit(10)',
      )).toEqual([]);
      expect(getQueryBoostRequiredSteps(
        'findAll() then resample("5m", "avg", p -> { p.tempC })'
          + ' then groupBy(p -> { p.status })'
          + ' then dedup(p -> { p.tempC })'
          + ' then resample("1h", "max", p -> { p.tempC })',
      )).toEqual(['resample', 'groupBy', 'distinct']);
    });

    it('shares the Standard-to-Boost prompt wording', () => {
      expect(formatBoostRequiredMessage(['resample', 'groupBy'])).toBe(
        'This query uses boost-only steps: resample, groupBy. Switch Query Type to Boost to continue.',
      );
    });
  });

  describe('Prototype pollution protection', () => {
    it('rejects __proto__, constructor, and prototype field paths', () => {
      expect(() =>
        evaluateQuery('findAll() then compute(p -> { p.__proto__.polluted }, 1)', mockDataset),
      ).toThrow();
      expect(() =>
        evaluateQuery('findAll() then compute(p -> { p.constructor.prototype.polluted }, 1)', mockDataset),
      ).toThrow();
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });
});
