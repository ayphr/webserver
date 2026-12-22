export const READINGS_TABLE = 'readings' as const;

export const READINGS_COLUMNS = [
  'timestamp',
  'temperature',
  'humidity',
  'airPressure',
  'serial',
  'device',
] as const;

export type ReadingsColumn = (typeof READINGS_COLUMNS)[number];

/**
 * Compact, model-facing reference for the SQLite SQL dialect used by Ayphr queries.
 * Kept beside the validator so query-authoring prompts and editor docs share one source of truth.
 */
export const SQL_REFERENCE = `Ayphr queries use read-only SQLite SQL against a single table named readings.

SCHEMA
  readings (
    timestamp   TEXT,     -- ISO-8601 UTC timestamp (e.g. '2026-01-01T12:00:00.000Z')
    temperature REAL,     -- degrees Celsius
    humidity    REAL,     -- relative percent
    airPressure REAL,     -- hectopascals (hPa)
    serial      INTEGER,  -- device serial number
    device      TEXT      -- device display name
  )

SUPPORTED SQL
  - Exactly one read-only SELECT or WITH ... SELECT statement.
  - Standard SQLite clauses: SELECT, FROM, WHERE, GROUP BY, HAVING, ORDER BY, LIMIT, OFFSET, DISTINCT, CASE WHEN, UNION, JOIN, subqueries, and window functions (OVER (...)).
  - Standard SQLite functions: COUNT, AVG, MIN, MAX, SUM, ROUND, ABS, COALESCE, IFNULL, NULLIF, LOWER, UPPER, LENGTH, SUBSTR, datetime, date, time, strftime, julianday.
  - String literals use single quotes: 'Greenhouse'. Identifiers with special characters use double quotes.

BOOST-ONLY FEATURES
  These clauses require Boost mode: DISTINCT, GROUP BY, HAVING, window functions (OVER (...)), JOIN, WITH (CTEs), subqueries, and set operations (UNION, INTERSECT, EXCEPT). Use them when the request genuinely needs them; the UI will offer to switch to Boost.

EXAMPLES
  SELECT timestamp, temperature, humidity, airPressure, serial, device FROM readings WHERE temperature > 25 ORDER BY timestamp DESC LIMIT 10
  SELECT timestamp, temperature, humidity FROM readings WHERE temperature > 25 AND humidity IS NOT NULL ORDER BY timestamp DESC LIMIT 20
  SELECT COUNT(*) AS count FROM readings WHERE airPressure BETWEEN 980 AND 1030
  SELECT strftime('%Y-%m-%d %H:00:00Z', timestamp) AS hour, ROUND(AVG(temperature), 2) AS avg_temp FROM readings GROUP BY hour ORDER BY hour ASC
  SELECT timestamp, temperature, device FROM readings WHERE device = 'Greenhouse' ORDER BY timestamp DESC LIMIT 1
  SELECT timestamp, temperature, ROUND((temperature * 1.8) + 32, 1) AS temp_f FROM readings ORDER BY temp_f DESC LIMIT 10

RULES
  - Query only the readings table (and any CTEs you define in WITH).
  - Write only SELECT or WITH ... SELECT. Never write INSERT, UPDATE, DELETE, DROP, ALTER, CREATE, PRAGMA, ATTACH, or multiple statements.
  - Do not add unnecessary timestamp range filters; the selected dashboard range is already applied outside the query.
  - The selected devices are already applied outside the query. Filter by device or serial only when the request names a specific device within the selection.
  - Keep the query clean, simple, and free of explanatory prose.`;
