import { describe, expect, test } from 'bun:test';
import { executeSqlQuery, type SqlTelemetryRow } from './sqlExecutor';

const sampleRows: SqlTelemetryRow[] = [
  { timestamp: '2026-01-01T10:00:00.000Z', temperature: 19.5, humidity: 50, airPressure: 1012, serial: 101, device: 'Lab' },
  { timestamp: '2026-01-01T11:00:00.000Z', temperature: 22.0, humidity: 48, airPressure: 1011, serial: 101, device: 'Lab' },
  { timestamp: '2026-01-01T12:00:00.000Z', temperature: 25.5, humidity: 42, airPressure: 1010, serial: 202, device: 'Greenhouse' },
];

describe('executeSqlQuery', () => {
  test('filters, orders, and limits rows from readings', () => {
    const rows = executeSqlQuery(
      'SELECT device, temperature FROM readings WHERE temperature > 20 ORDER BY temperature DESC LIMIT 2',
      sampleRows,
    );
    expect(rows).toEqual([
      { device: 'Greenhouse', temperature: 25.5 },
      { device: 'Lab', temperature: 22.0 },
    ]);
  });

  test('supports GROUP BY aggregations across multiple devices', () => {
    const rows = executeSqlQuery(
      'SELECT device, COUNT(*) AS count, ROUND(AVG(temperature), 2) AS avg_temp FROM readings GROUP BY device ORDER BY device ASC',
      sampleRows,
    );
    expect(rows).toEqual([
      { device: 'Greenhouse', count: 1, avg_temp: 25.5 },
      { device: 'Lab', count: 2, avg_temp: 20.75 },
    ]);
  });

  test('rejects disallowed SQL statements', () => {
    expect(() => executeSqlQuery('DELETE FROM readings', sampleRows)).toThrow();
    expect(() => executeSqlQuery('SELECT * FROM sqlite_master', sampleRows)).toThrow();
  });
});
