export type AlertMetric =
  | 'temperature'
  | 'humidity'
  | 'airPressure'
  | 'vpd'
  | 'absoluteHumidity'
  | 'actualVapourPressure'
  | 'saturatedVapourPressure'
  | 'dewPoint'
  | 'wetBulb'
  | 'humidityRatio'
  | 'moistAirDensity'
  | 'enthalpy'
  | 'apparentTemp'
  | 'dewPointDeficit';

export type AlertOperator =
  | 'lt'
  | 'gt'
  | 'eq'
  | 'neq'
  | 'within_abs'
  | 'outside_abs'
  | 'within_pct'
  | 'outside_pct';

export type AlertLogic = 'and' | 'or';

export type AlertCondition = {
  metric: AlertMetric;
  operator: AlertOperator;
  value: number;
  /** Tolerance amount or percentage used by within_* / outside_* operators. */
  tolerance?: number;
};

export type DeviceAlert = {
  id: string;
  serial: number;
  teamId: string;
  name: string;
  enabled: boolean;
  /** Standard read-only SQLite SQL query against `readings`; fires when at least one row is returned. */
  query?: string;
  /** Legacy condition-builder fields kept optional for backward compatibility. */
  logic?: AlertLogic;
  conditions?: AlertCondition[];
  integrationIds: string[];
  /** Minutes between repeated notifications while the alert stays firing. */
  repeatIntervalMinutes: number;
  /** Whether the rule matched the most recently evaluated reading. */
  firing: boolean;
  lastTriggeredAt?: Date;
  lastNotifiedAt?: Date;
  /** Webhook delivery is suppressed until this instant. */
  mutedUntil?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AlertListPayload = {
  alerts: DeviceAlert[];
};

export type AlertPayload = {
  alert: DeviceAlert;
};

export type AlertCreateRequest = {
  name: string;
  enabled?: boolean;
  query?: string;
  logic?: AlertLogic;
  conditions?: AlertCondition[];
  integrationIds: string[];
  repeatIntervalMinutes: number;
  mutedUntil?: Date | null;
};

export const DEFAULT_ALERT_SQL_QUERY = `SELECT timestamp, temperature, humidity, airPressure
FROM readings
WHERE temperature > 30`;

export type AlertUpdateRequest = Partial<AlertCreateRequest>;

/** Outcome of delivering a test notification to one configured integration. */
export type AlertTestResult = {
  integrationId: string;
  ok: boolean;
  status?: number;
  error?: string;
};

export type AlertTestPayload = {
  results: AlertTestResult[];
};

export const ALERT_METRICS: readonly AlertMetric[] = [
  'temperature',
  'humidity',
  'airPressure',
  'vpd',
  'absoluteHumidity',
  'actualVapourPressure',
  'saturatedVapourPressure',
  'dewPoint',
  'wetBulb',
  'humidityRatio',
  'moistAirDensity',
  'enthalpy',
  'apparentTemp',
  'dewPointDeficit',
];

export const ALERT_OPERATORS: readonly AlertOperator[] = [
  'gt',
  'lt',
  'eq',
  'neq',
  'within_abs',
  'outside_abs',
  'within_pct',
  'outside_pct',
];

export const ALERT_LOGIC: readonly AlertLogic[] = ['and', 'or'];

export const ALERT_MAX_CONDITIONS = 6;
export const ALERT_MIN_REPEAT_MINUTES = 1;
export const ALERT_MAX_REPEAT_MINUTES = 10_080;
export const ALERT_NAME_MAX_LENGTH = 64;
/** Matches NOTIFICATIONS_COLLECTION 90-day TTL in server/src/lib/db/internal.ts. */
export const ACTIVITY_RETENTION_DAYS = 90;
export const ACTIVITY_RETENTION_MS = ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
