export type TemperatureUnit = 'celsius' | 'fahrenheit' | 'kelvin';

export const TEMPERATURE_UNIT_STORAGE_KEY = 'ayphr:temperatureUnit';

export const TEMPERATURE_UNIT_OPTIONS: ReadonlyArray<{ value: TemperatureUnit; label: string; symbol: string }> = [
  { value: 'celsius', label: 'Celsius (°C)', symbol: '°C' },
  { value: 'fahrenheit', label: 'Fahrenheit (°F)', symbol: '°F' },
  { value: 'kelvin', label: 'Kelvin (K)', symbol: 'K' },
];

export function isTemperatureUnit(value: unknown): value is TemperatureUnit {
  return value === 'celsius' || value === 'fahrenheit' || value === 'kelvin';
}

export function temperatureUnitSymbol(unit: TemperatureUnit): string {
  switch (unit) {
    case 'fahrenheit':
      return '°F';
    case 'kelvin':
      return 'K';
    case 'celsius':
    default:
      return '°C';
  }
}

export function temperatureShortSymbol(unit: TemperatureUnit): string {
  return unit === 'kelvin' ? 'K' : '°';
}

export function convertTemperature(celsius: number, unit: TemperatureUnit): number {
  if (!Number.isFinite(celsius)) return celsius;
  switch (unit) {
    case 'fahrenheit':
      return (celsius * 9) / 5 + 32;
    case 'kelvin':
      return celsius + 273.15;
    case 'celsius':
    default:
      return celsius;
  }
}

export function convertTemperatureDelta(deltaC: number, unit: TemperatureUnit): number {
  if (!Number.isFinite(deltaC)) return deltaC;
  switch (unit) {
    case 'fahrenheit':
      return (deltaC * 9) / 5;
    case 'kelvin':
    case 'celsius':
    default:
      return deltaC;
  }
}

export function formatTemperature(
  celsius: number,
  unit: TemperatureUnit,
  options?: { decimals?: number; space?: boolean; short?: boolean },
): string {
  if (!Number.isFinite(celsius)) return '—';
  const decimals = options?.decimals ?? 1;
  const converted = convertTemperature(celsius, unit);
  const symbol = options?.short ? temperatureShortSymbol(unit) : temperatureUnitSymbol(unit);
  const sep = options?.space ? ' ' : '';
  return `${converted.toFixed(decimals)}${sep}${symbol}`;
}

export function formatTemperatureDelta(
  deltaC: number,
  unit: TemperatureUnit,
  options?: { decimals?: number; space?: boolean },
): string {
  if (!Number.isFinite(deltaC)) return '—';
  const decimals = options?.decimals ?? 1;
  const converted = convertTemperatureDelta(deltaC, unit);
  const sign = converted > 0 ? '+' : '';
  const sep = options?.space ? ' ' : '';
  return `${sign}${converted.toFixed(decimals)}${sep}${temperatureUnitSymbol(unit)}`;
}

export function readStoredTemperatureUnit(): TemperatureUnit {
  try {
    const raw = globalThis.localStorage?.getItem(TEMPERATURE_UNIT_STORAGE_KEY);
    return isTemperatureUnit(raw) ? raw : 'celsius';
  } catch {
    return 'celsius';
  }
}
