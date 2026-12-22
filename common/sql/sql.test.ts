import { describe, expect, test } from 'bun:test';
import {
  estimateSqlComputeUnits,
  formatSql,
  getSqlBoostRequiredClauses,
  inspectSqlQuery,
  validateSqlQuery,
} from './index';

describe('SQL validator & inspector', () => {
  test('accepts standard read-only SELECT queries against readings', () => {
    expect(validateSqlQuery('SELECT * FROM readings')).toEqual({ valid: true });
    expect(
      validateSqlQuery(
        'SELECT timestamp, temperature FROM readings WHERE temperature > 20 ORDER BY timestamp DESC LIMIT 10;',
      ),
    ).toEqual({ valid: true });
  });

  test('accepts WITH CTEs referencing readings', () => {
    const query = `
      WITH warm AS (
        SELECT timestamp, temperature, device FROM readings WHERE temperature > 22
      )
      SELECT * FROM warm ORDER BY timestamp DESC LIMIT 5
    `;
    const inspection = inspectSqlQuery(query);
    expect(inspection.hasCte).toBe(true);
    expect(inspection.ctes).toEqual(['warm']);
    expect(inspection.tables).toEqual(['readings', 'warm']);
    expect(inspection.hasSubquery).toBe(false);
  });

  test('rejects empty, multi-statement, and non-SELECT queries', () => {
    expect(validateSqlQuery('').valid).toBe(false);
    expect(validateSqlQuery('   ;  ').valid).toBe(false);
    expect(validateSqlQuery('SELECT * FROM readings; SELECT * FROM readings').valid).toBe(false);
    expect(validateSqlQuery('DELETE FROM readings').valid).toBe(false);
    expect(validateSqlQuery('DROP TABLE readings').valid).toBe(false);
    expect(validateSqlQuery('INSERT INTO readings VALUES (1, 2, 3, 4, 5, \'x\')').valid).toBe(false);
    expect(validateSqlQuery('PRAGMA table_info(readings)').valid).toBe(false);
    expect(validateSqlQuery('ATTACH DATABASE \':memory:\' AS other').valid).toBe(false);
  });

  test('rejects unauthorized tables and schema-qualified references', () => {
    expect(validateSqlQuery('SELECT * FROM sqlite_master').valid).toBe(false);
    expect(validateSqlQuery('SELECT * FROM users').valid).toBe(false);
    expect(validateSqlQuery('SELECT * FROM main.readings').valid).toBe(false);
  });

  test('rejects disallowed functions', () => {
    expect(validateSqlQuery("SELECT load_extension('evil') FROM readings").valid).toBe(false);
  });

  test('rejects unbalanced parentheses and unterminated literals', () => {
    expect(validateSqlQuery('SELECT * FROM readings WHERE (temperature > 20').valid).toBe(false);
    expect(validateSqlQuery("SELECT * FROM readings WHERE device = 'Lab").valid).toBe(false);
    expect(validateSqlQuery('SELECT * FROM readings /* unterminated').valid).toBe(false);
  });

  test('does not allow legacy TQL queries', () => {
    expect(validateSqlQuery('findAll(p -> { p.temperature > 20 })').valid).toBe(false);
  });
});

describe('SQL Boost detection', () => {
  test('standard queries require no Boost clauses', () => {
    expect(
      getSqlBoostRequiredClauses(
        'SELECT timestamp, temperature, (temperature * 1.8) + 32 AS temp_f FROM readings WHERE temperature > 20 ORDER BY timestamp DESC LIMIT 100',
      ),
    ).toEqual([]);
  });

  test('detects Boost-only clauses', () => {
    expect(getSqlBoostRequiredClauses('SELECT DISTINCT device FROM readings')).toContain('DISTINCT');
    expect(
      getSqlBoostRequiredClauses('SELECT device, AVG(temperature) FROM readings GROUP BY device'),
    ).toContain('GROUP BY');
    expect(
      getSqlBoostRequiredClauses('SELECT device, COUNT(*) AS c FROM readings GROUP BY device HAVING c > 1'),
    ).toContain('HAVING');
    expect(
      getSqlBoostRequiredClauses('SELECT timestamp, AVG(temperature) OVER (ORDER BY timestamp ROWS 5 PRECEDING) FROM readings'),
    ).toContain('window functions (OVER)');
    expect(
      getSqlBoostRequiredClauses('SELECT * FROM readings r1 JOIN readings r2 ON r1.timestamp = r2.timestamp'),
    ).toContain('JOIN');
    expect(
      getSqlBoostRequiredClauses('SELECT * FROM readings WHERE temperature > (SELECT AVG(temperature) FROM readings)'),
    ).toContain('subqueries');
    expect(
      getSqlBoostRequiredClauses('SELECT device FROM readings UNION SELECT device FROM readings'),
    ).toContain('set operations (UNION/INTERSECT/EXCEPT)');
  });
});

describe('SQL compute estimation', () => {
  test('scales compute units with point count and query complexity', () => {
    const simpleSmall = estimateSqlComputeUnits('SELECT * FROM readings', 100);
    const simpleLarge = estimateSqlComputeUnits('SELECT * FROM readings', 10_000);
    const complexLarge = estimateSqlComputeUnits(
      'SELECT device, AVG(temperature) FROM readings WHERE temperature > 20 GROUP BY device ORDER BY device DESC',
      10_000,
    );

    expect(simpleLarge.units).toBeGreaterThan(simpleSmall.units);
    expect(complexLarge.units).toBeGreaterThan(simpleLarge.units);
  });
});

describe('SQL formatter', () => {
  test('formats clauses onto separate lines and uppercases keywords', () => {
    const formatted = formatSql('select timestamp, temperature from readings where temperature > 20 order by timestamp desc limit 10');
    expect(formatted).toBe(
      [
        'SELECT timestamp, temperature',
        'FROM readings',
        'WHERE temperature > 20',
        'ORDER BY timestamp DESC',
        'LIMIT 10',
      ].join('\n'),
    );
    expect(formatSql(formatted)).toBe(formatted);
  });

  test('returns empty string for whitespace-only input', () => {
    expect(formatSql('   ')).toBe('');
  });
});
