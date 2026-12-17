import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  TEMPERATURE_UNIT_STORAGE_KEY,
  convertTemperature,
  convertTemperatureDelta,
  formatTemperature,
  formatTemperatureDelta,
  isTemperatureUnit,
  readStoredTemperatureUnit,
  temperatureShortSymbol,
  temperatureUnitSymbol,
  type TemperatureUnit,
} from '../lib/temperature';

type TemperatureUnitContextValue = {
  unit: TemperatureUnit;
  symbol: string;
  shortSymbol: string;
  setUnit: (unit: TemperatureUnit) => void;
  convert: (celsius: number) => number;
  convertDelta: (deltaC: number) => number;
  format: (celsius: number, options?: { decimals?: number; space?: boolean; short?: boolean }) => string;
  formatDelta: (deltaC: number, options?: { decimals?: number; space?: boolean }) => string;
};

const defaultContext: TemperatureUnitContextValue = {
  unit: 'celsius',
  symbol: '°C',
  shortSymbol: '°',
  setUnit: () => undefined,
  convert: (c) => c,
  convertDelta: (d) => d,
  format: (c, options) => formatTemperature(c, 'celsius', options),
  formatDelta: (d, options) => formatTemperatureDelta(d, 'celsius', options),
};

const TemperatureUnitContext = createContext<TemperatureUnitContextValue>(defaultContext);

export function TemperatureUnitProvider({ children }: { children: React.ReactNode }) {
  const [unit, setUnitState] = useState<TemperatureUnit>(readStoredTemperatureUnit);

  const setUnit = useCallback((next: TemperatureUnit) => {
    setUnitState(next);
    try {
      globalThis.localStorage?.setItem(TEMPERATURE_UNIT_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === TEMPERATURE_UNIT_STORAGE_KEY && isTemperatureUnit(event.newValue)) {
        setUnitState(event.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const value = useMemo<TemperatureUnitContextValue>(
    () => ({
      unit,
      symbol: temperatureUnitSymbol(unit),
      shortSymbol: temperatureShortSymbol(unit),
      setUnit,
      convert: (celsius) => convertTemperature(celsius, unit),
      convertDelta: (deltaC) => convertTemperatureDelta(deltaC, unit),
      format: (celsius, options) => formatTemperature(celsius, unit, options),
      formatDelta: (deltaC, options) => formatTemperatureDelta(deltaC, unit, options),
    }),
    [unit, setUnit],
  );

  return <TemperatureUnitContext.Provider value={value}>{children}</TemperatureUnitContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- context hook paired with provider
export function useTemperatureUnit(): TemperatureUnitContextValue {
  return useContext(TemperatureUnitContext);
}
