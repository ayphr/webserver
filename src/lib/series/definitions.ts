import type { DataPoint } from '@common';
import * as P from '@common';

export type SeriesId =
  | 'temperature'
  | 'humidity'
  | 'pressure'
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
  | 'dewPointDeficit'
  | `custom:${string}`;

/** Distinct markers keep series distinguishable without relying on colour. */
export type SeriesPointStyle =
  | 'circle'
  | 'cross'
  | 'crossRot'
  | 'dash'
  | 'line'
  | 'rect'
  | 'rectRounded'
  | 'rectRot'
  | 'star'
  | 'triangle';

export type SeriesDefinition = {
  id: SeriesId;
  /** Display label used in dropdowns, legends and summaries. */
  label: string;
  /** Short label for summary columns. */
  shortLabel: string;
  unit: string;
  color: string;
  dash: number[];
  pointStyle: SeriesPointStyle;
  defaultEnabled: boolean;
  isCalculated: boolean;
  getValue: (point: DataPoint) => number | null;
};

function hasFinite(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function withTemp(
  fn: (temperature: number) => number,
): (point: DataPoint) => number | null {
  return (p) => (hasFinite(p.temperature) ? fn(p.temperature) : null);
}

function withTempHumidity(
  fn: (temperature: number, humidity: number) => number,
): (point: DataPoint) => number | null {
  return (p) =>
    hasFinite(p.temperature) && hasFinite(p.humidity)
      ? fn(p.temperature, p.humidity)
      : null;
}

function withTempHumidityPressure(
  fn: (temperature: number, humidity: number, airPressure: number) => number,
): (point: DataPoint) => number | null {
  return (p) =>
    hasFinite(p.temperature) && hasFinite(p.humidity) && hasFinite(p.airPressure)
      ? fn(p.temperature, p.humidity, p.airPressure)
      : null;
}

export const SERIES_DEFINITIONS: SeriesDefinition[] = [
  {
    id: 'temperature',
    label: 'Temperature (°C)',
    shortLabel: 'Temperature',
    unit: '°C',
    color: 'var(--accent-green-solid)',
    dash: [],
    pointStyle: 'circle',
    defaultEnabled: true,
    isCalculated: false,
    getValue: (p) => (hasFinite(p.temperature) ? p.temperature : null),
  },
  {
    id: 'humidity',
    label: 'Relative Humidity (%)',
    shortLabel: 'Humidity',
    unit: '%',
    color: 'var(--accent-yellow-solid)',
    dash: [5, 4],
    pointStyle: 'rect',
    defaultEnabled: true,
    isCalculated: false,
    getValue: (p) => (hasFinite(p.humidity) ? p.humidity : null),
  },
  {
    id: 'pressure',
    label: 'Pressure (hPa)',
    shortLabel: 'Pressure',
    unit: 'hPa',
    color: 'var(--accent-red-solid)',
    dash: [2, 3],
    pointStyle: 'triangle',
    defaultEnabled: true,
    isCalculated: false,
    getValue: (p) => (hasFinite(p.airPressure) ? p.airPressure : null),
  },
  {
    id: 'vpd',
    label: 'Vapour Pressure Deficit (hPa)',
    shortLabel: 'VPD',
    unit: 'hPa',
    color: 'var(--accent-purple-solid)',
    dash: [6, 2],
    pointStyle: 'rectRot',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidity(P.vapourPressureDeficit),
  },
  {
    id: 'absoluteHumidity',
    label: 'Absolute Humidity (g/m³)',
    shortLabel: 'Abs. Humidity',
    unit: 'g/m³',
    color: 'var(--accent-orange-solid)',
    dash: [1, 3],
    pointStyle: 'cross',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidity(P.absoluteHumidity),
  },
  {
    id: 'actualVapourPressure',
    label: 'Actual Vapour Pressure (hPa)',
    shortLabel: 'Actual VP',
    unit: 'hPa',
    color: 'var(--accent-pink-solid)',
    dash: [4, 4],
    pointStyle: 'star',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidity(P.actualVapourPressure),
  },
  {
    id: 'saturatedVapourPressure',
    label: 'Saturated Vapour Pressure (hPa)',
    shortLabel: 'Sat. VP',
    unit: 'hPa',
    color: 'var(--accent-aqua-solid)',
    dash: [8, 2],
    pointStyle: 'line',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTemp(P.saturationVapourPressure),
  },
  {
    id: 'dewPoint',
    label: 'Dew Point Temp (°C)',
    shortLabel: 'Dew Point',
    unit: '°C',
    color: 'var(--accent-blue-solid)',
    dash: [3, 3],
    pointStyle: 'dash',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidity(P.dewPointTemperature),
  },
  {
    id: 'wetBulb',
    label: 'Wet Bulb Temp (°C)',
    shortLabel: 'Wet Bulb',
    unit: '°C',
    color: 'var(--accent-teal-solid)',
    dash: [2, 2, 6, 2],
    pointStyle: 'rectRounded',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidity(P.wetBulbTemperature),
  },
  {
    id: 'humidityRatio',
    label: 'Humidity Ratio (g/kg)',
    shortLabel: 'Hum. Ratio',
    unit: 'g/kg',
    color: 'var(--accent-indigo-solid)',
    dash: [7, 3, 1, 3],
    pointStyle: 'crossRot',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidityPressure(P.humidityRatio),
  },
  {
    id: 'moistAirDensity',
    label: 'Moist Air Density (kg/m³)',
    shortLabel: 'Moist Air Density',
    unit: 'kg/m³',
    color: 'var(--accent-lime-solid)',
    dash: [5, 2, 1, 2],
    pointStyle: 'triangle',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidityPressure(P.moistAirDensity),
  },
  {
    id: 'enthalpy',
    label: 'Enthalpy (kJ/kg)',
    shortLabel: 'Enthalpy',
    unit: 'kJ/kg',
    color: 'var(--accent-rose-solid)',
    dash: [4, 2, 1, 2, 1, 2],
    pointStyle: 'circle',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidityPressure(P.enthalpy),
  },
  {
    id: 'apparentTemp',
    label: 'Apparent Temp (°C)',
    shortLabel: 'Apparent Temp',
    unit: '°C',
    color: 'var(--accent-amber-solid)',
    dash: [2, 4],
    pointStyle: 'star',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidity(P.apparentTemperature),
  },
  {
    id: 'dewPointDeficit',
    label: 'Dew Point Deficit (°C)',
    shortLabel: 'Dew Point Deficit',
    unit: '°C',
    color: 'var(--accent-cyan-solid)',
    dash: [1, 2, 3, 2],
    pointStyle: 'rect',
    defaultEnabled: false,
    isCalculated: true,
    getValue: withTempHumidity(P.dewPointDeficit),
  },
];

const CUSTOM_SERIES_COLORS = [
  'var(--accent-blue-solid)',
  'var(--accent-teal-solid)',
  'var(--accent-orange-solid)',
  'var(--accent-indigo-solid)',
  'var(--accent-cyan-solid)',
  'var(--accent-amber-solid)',
];

const CUSTOM_POINT_STYLES: SeriesPointStyle[] = [
  'circle',
  'rect',
  'triangle',
  'rectRot',
  'cross',
  'star',
];

export function buildCustomSeriesDefinitions(
  customMetrics: Array<{ key: string; label?: string; unit?: string }> | undefined,
): SeriesDefinition[] {
  if (!customMetrics || customMetrics.length === 0) return [];
  return customMetrics.map((metric, index) => {
    const shortLabel = metric.label?.trim() || metric.key;
    const unit = metric.unit?.trim() || '';
    return {
      id: `custom:${metric.key}`,
      label: unit ? `${shortLabel} (${unit})` : shortLabel,
      shortLabel,
      unit,
      color: CUSTOM_SERIES_COLORS[index % CUSTOM_SERIES_COLORS.length]!,
      dash: [],
      pointStyle: CUSTOM_POINT_STYLES[index % CUSTOM_POINT_STYLES.length]!,
      defaultEnabled: true,
      isCalculated: false,
      getValue: (p) => {
        const raw = p.metrics?.[metric.key];
        return hasFinite(raw) ? raw : null;
      },
    };
  });
}

export function getSeriesDefinition(
  id: SeriesId,
  customDefs: readonly SeriesDefinition[] = [],
): SeriesDefinition | undefined {
  return SERIES_DEFINITIONS.find((s) => s.id === id) ?? customDefs.find((s) => s.id === id);
}

export function getSeriesValue(
  id: SeriesId,
  point: DataPoint,
  customDefs: readonly SeriesDefinition[] = [],
): number | null {
  const def = getSeriesDefinition(id, customDefs);
  if (!def) return null;
  return def.getValue(point);
}
