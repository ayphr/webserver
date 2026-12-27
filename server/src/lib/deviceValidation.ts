import {
  CUSTOM_METRIC_KEY_REGEX,
  MAX_CUSTOM_METRICS_PER_DEVICE,
  type CustomMetricDefinition,
  type DataPoint,
} from '@common';

const MAX_SERIAL = 0xFFFFFFFF;
const MAX_NAME_LENGTH = 64;
const MAX_POINTS_PER_UPLOAD = 2_000;
const MAX_METRIC_LABEL_LENGTH = 64;
const MAX_METRIC_UNIT_LENGTH = 24;

const RESERVED_READING_KEYS = new Set([
  'timestamp',
  'temperature',
  'humidity',
  'airPressure',
  'metrics',
  'token',
  'meta',
]);

export function parseSerial(value: unknown): number | null {
  let serial: number;

  if (typeof value === 'number') {
    serial = value;
  } else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    serial = Number(value.trim());
  } else {
    return null;
  }

  if (!Number.isInteger(serial) || serial < 0 || serial > MAX_SERIAL) return null;
  return serial;
}

export function parseName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  if (!name || name.length > MAX_NAME_LENGTH) return null;
  return name;
}

export function parseTimestamp(value: unknown): Date | null {
  const ms = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(ms)) return null;
  return new Date(Math.round(ms / 1000) * 1000);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function parseCustomMetricKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = value.trim();
  if (!CUSTOM_METRIC_KEY_REGEX.test(key)) return null;
  if (RESERVED_READING_KEYS.has(key)) return null;
  return key;
}

export function parseCustomMetrics(value: unknown): CustomMetricDefinition[] | null {
  if (!Array.isArray(value) || value.length > MAX_CUSTOM_METRICS_PER_DEVICE) return null;
  const seen = new Set<string>();
  const result: CustomMetricDefinition[] = [];

  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null;
    const item = entry as Record<string, unknown>;
    const key = parseCustomMetricKey(item.key);
    if (!key || seen.has(key)) return null;
    seen.add(key);

    const def: CustomMetricDefinition = { key };
    if (typeof item.label === 'string') {
      const label = item.label.trim();
      if (label.length > MAX_METRIC_LABEL_LENGTH) return null;
      if (label) def.label = label;
    }
    if (typeof item.unit === 'string') {
      const unit = item.unit.trim();
      if (unit.length > MAX_METRIC_UNIT_LENGTH) return null;
      if (unit) def.unit = unit;
    }
    result.push(def);
  }

  return result;
}

export function parseDataPoints(value: unknown): DataPoint[] | null {
  if (!Array.isArray(value) || value.length > MAX_POINTS_PER_UPLOAD) return null;

  const byTimestamp = new Map<number, DataPoint>();
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null;
    const item = entry as Record<string, unknown>;
    const timestamp = parseTimestamp(item.timestamp);

    if (
      !timestamp ||
      !isFiniteNumber(item.temperature) ||
      !isFiniteNumber(item.humidity) ||
      !isFiniteNumber(item.airPressure)
    ) {
      return null;
    }

    byTimestamp.set(timestamp.getTime(), {
      timestamp,
      temperature: item.temperature,
      humidity: item.humidity,
      airPressure: item.airPressure,
    });
  }

  return [...byTimestamp.values()];
}

/**
 * Parses a single partial telemetry reading (used by BYO HTTP `/api/v1/ingest`
 * and MQTT). Built-in fields (`temperature`, `humidity`, `airPressure`) are
 * optional/nullable; custom numeric keys may be provided either flat at the
 * top level or nested under `metrics`. At least one finite numeric reading is
 * required.
 */
export function parsePartialDataPoint(entry: unknown, defaultNow = new Date()): DataPoint | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const item = entry as Record<string, unknown>;

  let timestamp: Date;
  if (item.timestamp === undefined || item.timestamp === null || item.timestamp === '') {
    timestamp = new Date(Math.round(defaultNow.getTime() / 1000) * 1000);
  } else {
    const parsed = parseTimestamp(item.timestamp);
    if (!parsed) return null;
    timestamp = parsed;
  }

  let hasAnyNumeric = false;

  const parseOptionalBuiltIn = (key: 'temperature' | 'humidity' | 'airPressure'): number | null => {
    const raw = item[key];
    if (raw === undefined || raw === null) return null;
    if (!isFiniteNumber(raw)) throw new Error(`invalid ${key}`);
    hasAnyNumeric = true;
    return raw;
  };

  let temperature: number | null;
  let humidity: number | null;
  let airPressure: number | null;
  try {
    temperature = parseOptionalBuiltIn('temperature');
    humidity = parseOptionalBuiltIn('humidity');
    airPressure = parseOptionalBuiltIn('airPressure');
  } catch {
    return null;
  }

  const metrics: Record<string, number | null> = {};

  if (item.metrics !== undefined && item.metrics !== null) {
    if (typeof item.metrics !== 'object' || Array.isArray(item.metrics)) return null;
    for (const [rawKey, rawVal] of Object.entries(item.metrics as Record<string, unknown>)) {
      const key = parseCustomMetricKey(rawKey);
      if (!key) return null;
      if (rawVal === null || rawVal === undefined) {
        metrics[key] = null;
      } else if (isFiniteNumber(rawVal)) {
        metrics[key] = rawVal;
        hasAnyNumeric = true;
      } else {
        return null;
      }
    }
  }

  // Flat custom metric keys at the top level of the reading object.
  for (const [rawKey, rawVal] of Object.entries(item)) {
    if (RESERVED_READING_KEYS.has(rawKey)) continue;
    const key = parseCustomMetricKey(rawKey);
    if (!key) return null;
    if (rawVal === null || rawVal === undefined) {
      metrics[key] = null;
    } else if (isFiniteNumber(rawVal)) {
      metrics[key] = rawVal;
      hasAnyNumeric = true;
    } else {
      return null;
    }
  }

  if (!hasAnyNumeric) return null;

  return {
    timestamp,
    temperature,
    humidity,
    airPressure,
    ...(Object.keys(metrics).length > 0 ? { metrics } : {}),
  };
}

/**
 * Parses an ingest payload accepting either a single reading object or
 * `{ readings: [...] }` / `{ data: [...] }` (up to MAX_POINTS_PER_UPLOAD).
 */
export function parseIngestReadings(body: unknown, defaultNow = new Date()): DataPoint[] | null {
  if (!body || typeof body !== 'object') return null;

  let rawList: unknown[];
  if (Array.isArray(body)) {
    rawList = body;
  } else {
    const obj = body as Record<string, unknown>;
    if (Array.isArray(obj.readings)) {
      rawList = obj.readings;
    } else if (Array.isArray(obj.data)) {
      rawList = obj.data;
    } else {
      rawList = [obj];
    }
  }

  if (rawList.length === 0 || rawList.length > MAX_POINTS_PER_UPLOAD) return null;

  const byTimestamp = new Map<number, DataPoint>();
  for (const entry of rawList) {
    const point = parsePartialDataPoint(entry, defaultNow);
    if (!point) return null;

    const key = point.timestamp.getTime();
    const existing = byTimestamp.get(key);
    if (!existing) {
      byTimestamp.set(key, point);
      continue;
    }

    // Merge duplicate timestamps within the same batch so partial readings combine.
    byTimestamp.set(key, {
      timestamp: point.timestamp,
      temperature: point.temperature !== null ? point.temperature : existing.temperature,
      humidity: point.humidity !== null ? point.humidity : existing.humidity,
      airPressure: point.airPressure !== null ? point.airPressure : existing.airPressure,
      ...(existing.metrics || point.metrics
        ? { metrics: { ...(existing.metrics ?? {}), ...(point.metrics ?? {}) } }
        : {}),
    });
  }

  return [...byTimestamp.values()];
}

export function getDeviceToken(body: Record<string, unknown> | null): string | null {
  const fromBody = body?.token;
  if (typeof fromBody === 'string' && fromBody.trim()) return fromBody.trim();
  return null;
}
