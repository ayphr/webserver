import type { ForecastOutput } from '../forecast/types';

/**
 * Shared forecast contracts. The server runs the state-estimation engine and
 * returns a compact payload; the client renders it on top of the recent
 * telemetry history.
 */

/** Total time horizon covered by a device forecast, in seconds. */
export const FORECAST_HORIZON_SECONDS = 12 * 60 * 60;

/** Base spacing between forecast samples near the anchor, in seconds. */
export const FORECAST_STEP_SECONDS = 5 * 60;

/** Maximum saved modelling runs retained per team workspace. */
export const MAX_SAVED_FORECASTS_PER_TEAM = 50;

/** A single point of a device forecast, including ensemble uncertainty. */
export type ForecastSample = {
  timestamp: Date;
  temperature: number;
  humidity: number;
  airPressure: number;
  temperatureStd: number;
  humidityStd: number;
  airPressureStd: number;
};

export type DeviceForecastPayload = {
  serial: number;
  /** When the forecast was produced. */
  generatedAt: Date;
  /** Timestamp of the most recent real observation the forecast is anchored to. */
  anchorTimestamp: Date;
  /** Total horizon covered, in seconds. */
  horizonSeconds: number;
  /** Spacing between samples, in seconds. */
  stepSeconds: number;
  samples: ForecastSample[];
};

/** Payload returned when the user's plan does not include forecasting. */
export type DeviceForecastLockedPayload = {
  serial: number;
  locked: true;
  requiredPlans: string[];
};

export type SavedForecastOffsetMode = 'bias' | 'psychrometric';

export type SavedForecastOffsets = {
  /** Always stored internally in °C */
  temperatureC: number;
  humidityPct: number;
  pressureHpa: number;
};

export type SavedForecastConfig = {
  label: string;
  horizonMinutes: number;
  historyDays: number;
  offsetMode: SavedForecastOffsetMode;
  offsets: SavedForecastOffsets;
};

/** A server-persisted forecast run shared across a team workspace. */
export type SavedForecastRecord = {
  id: string;
  teamId: string;
  createdByUuid: string;
  createdByUsername: string;
  label: string;
  deviceSerial: number;
  deviceName: string;
  savedAt: Date;
  config: SavedForecastConfig;
  anchorTimestamp: number;
  output: ForecastOutput;
};

export type SavedForecastCreateInput = {
  label: string;
  deviceSerial: number;
  deviceName: string;
  config: SavedForecastConfig;
  anchorTimestamp: number;
  output: ForecastOutput;
};

export type SavedForecastListPayload = {
  forecasts: SavedForecastRecord[];
};

export type SavedForecastPayload = {
  forecast: SavedForecastRecord;
};
