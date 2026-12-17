import { describe, expect, it } from 'bun:test';
import {
  convertTemperature,
  convertTemperatureDelta,
  formatTemperature,
  formatTemperatureDelta,
  isTemperatureUnit,
  temperatureUnitSymbol,
} from './temperature';

describe('temperature helpers', () => {
  it('validates supported temperature units', () => {
    expect(isTemperatureUnit('celsius')).toBe(true);
    expect(isTemperatureUnit('fahrenheit')).toBe(true);
    expect(isTemperatureUnit('kelvin')).toBe(true);
    expect(isTemperatureUnit('rankine')).toBe(false);
  });

  it('converts celsius to fahrenheit and kelvin accurately', () => {
    expect(convertTemperature(0, 'celsius')).toBe(0);
    expect(convertTemperature(0, 'fahrenheit')).toBe(32);
    expect(convertTemperature(100, 'fahrenheit')).toBe(212);
    expect(convertTemperature(0, 'kelvin')).toBeCloseTo(273.15, 2);
    expect(convertTemperatureDelta(10, 'fahrenheit')).toBe(18);
    expect(convertTemperatureDelta(10, 'kelvin')).toBe(10);
  });

  it('formats values and deltas with matching symbols', () => {
    expect(formatTemperature(21.4, 'celsius', { space: true })).toBe('21.4 °C');
    expect(formatTemperature(21.4, 'fahrenheit', { space: true })).toBe('70.5 °F');
    expect(formatTemperature(21.4, 'kelvin', { space: true })).toBe('294.5 K');
    expect(formatTemperature(21.4, 'fahrenheit', { short: true })).toBe('70.5°');
    expect(formatTemperature(21.4, 'kelvin', { short: true })).toBe('294.5K');
    expect(formatTemperatureDelta(1, 'fahrenheit', { space: true })).toBe('+1.8 °F');
    expect(temperatureUnitSymbol('kelvin')).toBe('K');
  });
});
