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

export type AlertKind = 'sql' | 'connectivity';

export type DeviceAlert = {
  id: string;
  serial: number;
  teamId: string;
  name: string;
  enabled: boolean;
  /** Alert evaluation mode. Defaults to 'sql' when omitted. */
  kind?: AlertKind;
  /** Standard read-only SQLite SQL query against `readings`; fires when at least one row is returned. */
  query?: string;
  /** Legacy condition-builder fields kept optional for backward compatibility. */
  logic?: AlertLogic;
  conditions?: AlertCondition[];
  /** Minutes without an upload before a connectivity alert treats the device as offline. */
  offlineThresholdMinutes?: number;
  /** Send a notification when the device goes offline. Defaults to true. */
  notifyOffline?: boolean;
  /** Send a recovery notification when the device returns online after an offline alert. Defaults to true. */
  notifyOnline?: boolean;
  /** Repeat offline notifications every repeatIntervalMinutes while the device remains offline. Defaults to false. */
  repeatWhileOffline?: boolean;
  /** Timestamp when the device was first detected offline for the current outage. */
  offlineSince?: Date | null;
  /** Timestamp when the offline alert was last sent for the current outage. */
  offlineNotifiedAt?: Date | null;
  /** Timestamp when the device most recently recovered from an offline outage. */
  lastRecoveredAt?: Date | null;
  integrationIds: string[];
  /** Minutes between repeated notifications while the alert stays firing. */
  repeatIntervalMinutes: number;
  /** Whether the rule matched the most recently evaluated reading (or device is offline). */
  firing: boolean;
  lastTriggeredAt?: Date;
  lastNotifiedAt?: Date;
  /** Webhook/SMS delivery is suppressed until this instant. */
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
  kind?: AlertKind;
  query?: string;
  logic?: AlertLogic;
  conditions?: AlertCondition[];
  offlineThresholdMinutes?: number;
  notifyOffline?: boolean;
  notifyOnline?: boolean;
  repeatWhileOffline?: boolean;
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
