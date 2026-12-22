import { SQLite, sql } from '@codemirror/lang-sql';
import { linter, type Diagnostic } from '@codemirror/lint';
import { hoverTooltip, type Tooltip } from '@codemirror/view';
import { READINGS_COLUMNS, READINGS_TABLE, validateSqlQuery } from '@common';

const COLUMN_DOCS: Record<string, { type: string; description: string; example: string }> = {
  readings: {
    type: 'TABLE',
    description: 'Scoped telemetry readings for the selected devices and time range.',
    example: 'SELECT * FROM readings ORDER BY timestamp DESC LIMIT 100',
  },
  timestamp: {
    type: 'TEXT (ISO-8601 UTC)',
    description: 'Timestamp when the reading was recorded.',
    example: "WHERE timestamp >= '2026-01-01T00:00:00.000Z'",
  },
  temperature: {
    type: 'REAL (°C)',
    description: 'Ambient temperature in degrees Celsius.',
    example: 'WHERE temperature > 20',
  },
  humidity: {
    type: 'REAL (%)',
    description: 'Relative humidity percentage.',
    example: 'WHERE humidity BETWEEN 40 AND 60',
  },
  airPressure: {
    type: 'REAL (hPa)',
    description: 'Barometric air pressure in hectopascals.',
    example: 'ORDER BY airPressure DESC',
  },
  serial: {
    type: 'INTEGER',
    description: 'Device serial number.',
    example: 'WHERE serial = 12345',
  },
  device: {
    type: 'TEXT',
    description: 'Display name of the device.',
    example: "WHERE device = 'Greenhouse'",
  },
};

export const sqlLanguage = sql({
  dialect: SQLite,
  upperCaseKeywords: true,
  defaultTable: READINGS_TABLE,
  schema: {
    [READINGS_TABLE]: [...READINGS_COLUMNS],
  },
});

export const sqlLinter = linter((view): Diagnostic[] => {
  const doc = view.state.doc.toString();
  if (!doc.trim()) return [];
  const validation = validateSqlQuery(doc);
  if (validation.valid) return [];
  return [
    {
      from: 0,
      to: doc.length,
      severity: 'error',
      message: validation.error ?? 'Invalid SQL query',
    },
  ];
});

export const sqlHover = hoverTooltip((view, pos): Tooltip | null => {
  const line = view.state.doc.lineAt(pos);
  const offset = pos - line.from;
  const text = line.text;

  let start = offset;
  while (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1]!)) start -= 1;
  let end = offset;
  while (end < text.length && /[A-Za-z0-9_]/.test(text[end]!)) end += 1;
  if (start === end) return null;

  const word = text.slice(start, end);
  const doc = COLUMN_DOCS[word];
  if (!doc) return null;

  return {
    pos: line.from + start,
    end: line.from + end,
    above: true,
    create() {
      const dom = document.createElement('div');
      dom.className = 'sql-hover';

      const title = document.createElement('div');
      title.className = 'sql-hover__title';
      title.textContent = word;

      const sig = document.createElement('div');
      sig.className = 'sql-hover__signature';
      sig.textContent = doc.type;

      const desc = document.createElement('div');
      desc.className = 'sql-hover__description';
      desc.textContent = doc.description;

      const example = document.createElement('code');
      example.className = 'sql-hover__example';
      example.textContent = doc.example;

      dom.append(title, sig, desc, example);
      return { dom };
    },
  };
});
