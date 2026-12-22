import { Database } from 'bun:sqlite';
import { READINGS_TABLE, inspectSqlQuery } from '@common';

export type SqlTelemetryRow = {
  timestamp: Date | string;
  temperature: number | null;
  humidity: number | null;
  airPressure: number | null;
  serial: number;
  device: string;
};

export const MAX_SQL_RESULT_ROWS = 50_000;

/**
 * Executes a validated, read-only SQLite SQL query against an ephemeral
 * in-memory `readings` table populated with the scoped telemetry rows.
 */
export function executeSqlQuery(
  query: string,
  rows: SqlTelemetryRow[],
  options: { maxRows?: number } = {},
): Record<string, unknown>[] {
  const inspection = inspectSqlQuery(query);
  const maxRows = options.maxRows ?? MAX_SQL_RESULT_ROWS;
  const db = new Database(':memory:');

  try {
    db.exec(`
      CREATE TABLE ${READINGS_TABLE} (
        timestamp TEXT NOT NULL,
        temperature REAL,
        humidity REAL,
        airPressure REAL,
        serial INTEGER NOT NULL,
        device TEXT NOT NULL
      );
    `);

    const insert = db.prepare(`
      INSERT INTO ${READINGS_TABLE} (timestamp, temperature, humidity, airPressure, serial, device)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const insertAll = db.transaction((items: SqlTelemetryRow[]) => {
      for (const item of items) {
        const ts = item.timestamp instanceof Date
          ? item.timestamp.toISOString()
          : String(item.timestamp);
        insert.run(
          ts,
          typeof item.temperature === 'number' && Number.isFinite(item.temperature) ? item.temperature : null,
          typeof item.humidity === 'number' && Number.isFinite(item.humidity) ? item.humidity : null,
          typeof item.airPressure === 'number' && Number.isFinite(item.airPressure) ? item.airPressure : null,
          item.serial,
          item.device,
        );
      }
    });

    insertAll(rows);

    const stmt = db.prepare(inspection.normalized);
    const result = stmt.all() as Record<string, unknown>[];
    if (result.length > maxRows) {
      return result.slice(0, maxRows);
    }
    return result;
  } finally {
    db.close();
  }
}
