import type { AlertCondition, AlertLogic, AlertMetric, AlertOperator } from '../types/alert';
import type { DataPoint } from '../types/device';
import { getBoostRequiredClauses } from '../sql/requirements';
import { inspectSqlQuery, validateSqlQuery } from '../sql/validator';
import * as P from './psychrometrics';

export const ALERT_METRIC_META: Record<AlertMetric, { label: string; shortLabel: string; unit: string }> = {
  temperature: { label: 'Temperature', shortLabel: 'Temp', unit: '°C' },
  humidity: { label: 'Relative Humidity', shortLabel: 'Humidity', unit: '%' },
  airPressure: { label: 'Pressure', shortLabel: 'Pressure', unit: 'hPa' },
  vpd: { label: 'Vapour Pressure Deficit', shortLabel: 'VPD', unit: 'hPa' },
  absoluteHumidity: { label: 'Absolute Humidity', shortLabel: 'Abs. Humidity', unit: 'g/m³' },
  actualVapourPressure: { label: 'Actual Vapour Pressure', shortLabel: 'Actual VP', unit: 'hPa' },
  saturatedVapourPressure: { label: 'Saturated Vapour Pressure', shortLabel: 'Sat. VP', unit: 'hPa' },
  dewPoint: { label: 'Dew Point Temp', shortLabel: 'Dew Point', unit: '°C' },
  wetBulb: { label: 'Wet Bulb Temp', shortLabel: 'Wet Bulb', unit: '°C' },
  humidityRatio: { label: 'Humidity Ratio', shortLabel: 'Hum. Ratio', unit: 'g/kg' },
  moistAirDensity: { label: 'Moist Air Density', shortLabel: 'Air Density', unit: 'kg/m³' },
  enthalpy: { label: 'Enthalpy', shortLabel: 'Enthalpy', unit: 'kJ/kg' },
  apparentTemp: { label: 'Apparent Temp', shortLabel: 'Apparent Temp', unit: '°C' },
  dewPointDeficit: { label: 'Dew Point Deficit', shortLabel: 'Dew Deficit', unit: '°C' },
};

export function operatorNeedsTolerance(op: AlertOperator): boolean {
  return op === 'within_abs' || op === 'outside_abs' || op === 'within_pct' || op === 'outside_pct';
}

export function formatAlertCondition(c: AlertCondition, useShortLabel = true): string {
  const meta = ALERT_METRIC_META[c.metric];
  const name = useShortLabel ? meta.shortLabel : meta.label;
  const tol = c.tolerance ?? 0;
  switch (c.operator) {
    case 'gt':
      return `${name} > ${c.value} ${meta.unit}`;
    case 'lt':
      return `${name} < ${c.value} ${meta.unit}`;
    case 'eq':
      return `${name} = ${c.value} ${meta.unit}`;
    case 'neq':
      return `${name} ≠ ${c.value} ${meta.unit}`;
    case 'within_abs':
      return `${name} within ${c.value} ± ${tol} ${meta.unit}`;
    case 'outside_abs':
      return `${name} not within ${c.value} ± ${tol} ${meta.unit}`;
    case 'within_pct':
      return `${name} within ${c.value} ${meta.unit} ± ${tol}%`;
    case 'outside_pct':
      return `${name} not within ${c.value} ${meta.unit} ± ${tol}%`;
  }
}

export function getAlertMetricValue(
  reading: Pick<DataPoint, 'temperature' | 'humidity' | 'airPressure'>,
  metric: AlertMetric,
): number {
  switch (metric) {
    case 'temperature':
      return reading.temperature;
    case 'humidity':
      return reading.humidity;
    case 'airPressure':
      return reading.airPressure;
    case 'vpd':
      return P.vapourPressureDeficit(reading.temperature, reading.humidity);
    case 'absoluteHumidity':
      return P.absoluteHumidity(reading.temperature, reading.humidity);
    case 'actualVapourPressure':
      return P.actualVapourPressure(reading.temperature, reading.humidity);
    case 'saturatedVapourPressure':
      return P.saturationVapourPressure(reading.temperature);
    case 'dewPoint':
      return P.dewPointTemperature(reading.temperature, reading.humidity);
    case 'wetBulb':
      return P.wetBulbTemperature(reading.temperature, reading.humidity);
    case 'humidityRatio':
      return P.humidityRatio(reading.temperature, reading.humidity, reading.airPressure);
    case 'moistAirDensity':
      return P.moistAirDensity(reading.temperature, reading.humidity, reading.airPressure);
    case 'enthalpy':
      return P.enthalpy(reading.temperature, reading.humidity, reading.airPressure);
    case 'apparentTemp':
      return P.apparentTemperature(reading.temperature, reading.humidity);
    case 'dewPointDeficit':
      return P.dewPointDeficit(reading.temperature, reading.humidity);
    default:
      return Number.NaN;
  }
}

function conditionMatches(
  condition: AlertCondition,
  reading: Pick<DataPoint, 'temperature' | 'humidity' | 'airPressure'>,
): boolean {
  const actual = getAlertMetricValue(reading, condition.metric);
  if (!Number.isFinite(actual)) return false;
  const tol = Math.abs(condition.tolerance ?? 0);
  switch (condition.operator) {
    case 'lt':
      return actual < condition.value;
    case 'gt':
      return actual > condition.value;
    case 'eq':
      return Math.abs(actual - condition.value) <= 1e-6;
    case 'neq':
      return Math.abs(actual - condition.value) > 1e-6;
    case 'within_abs':
      return Math.abs(actual - condition.value) <= tol;
    case 'outside_abs':
      return Math.abs(actual - condition.value) > tol;
    case 'within_pct':
      return Math.abs(actual - condition.value) <= Math.abs(condition.value) * (tol / 100);
    case 'outside_pct':
      return Math.abs(actual - condition.value) > Math.abs(condition.value) * (tol / 100);
  }
}

export function evaluateAlertConditions(
  conditions: AlertCondition[],
  logic: AlertLogic,
  reading: Pick<DataPoint, 'temperature' | 'humidity' | 'airPressure'>,
): boolean {
  if (conditions.length === 0) return false;
  return logic === 'and'
    ? conditions.every((condition) => conditionMatches(condition, reading))
    : conditions.some((condition) => conditionMatches(condition, reading));
}

export type AlertSqlValidationResult = {
  valid: boolean;
  normalized?: string;
  error?: string;
};

/**
 * Validates that an alert query is a safe, read-only standard SQL query
 * (Boost-only clauses are not allowed for alerts).
 */
export function validateAlertSqlQuery(query: string): AlertSqlValidationResult {
  const trimmed = query.trim();
  if (!trimmed) return { valid: false, error: 'Enter a SQL query' };

  const syntax = validateSqlQuery(trimmed);
  if (!syntax.valid) {
    return { valid: false, error: syntax.error ?? 'Invalid SQL query' };
  }

  const inspection = inspectSqlQuery(trimmed);
  const boostClauses = getBoostRequiredClauses(inspection);
  if (boostClauses.length > 0) {
    return {
      valid: false,
      error: `Alerts can only use standard SQL queries. Remove boost-only features: ${boostClauses.join(', ')}.`,
    };
  }

  return { valid: true, normalized: inspection.normalized };
}
