export type SolarFeatures = {
  /** UTC-based or longitude-adjusted solar time fraction in [0, 1). */
  dayFraction: number;
  daySin: number;
  dayCos: number;
  /** Solar elevation angle in degrees (negative below horizon) when lat/lon provided, else null. */
  solarElevationDeg: number | null;
  /** Smooth [0, 1] clear-sky irradiance proxy based on sin(elevation). */
  clearSkyProxy: number | null;
};

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const SECONDS_PER_DAY = 86_400;

/**
 * Computes deterministic diurnal time-of-day harmonics and (when coordinates
 * are supplied) solar elevation angle using NOAA's simplified solar equations.
 */
export function computeSolarFeatures(
  timestampSeconds: number,
  coords?: { latitude: number; longitude: number } | null,
): SolarFeatures {
  const date = new Date(timestampSeconds * 1000);
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((date.getTime() - startOfYear) / (SECONDS_PER_DAY * 1000)) + 1;

  const utcSeconds =
    date.getUTCHours() * 3600 +
    date.getUTCMinutes() * 60 +
    date.getUTCSeconds();
  const lonOffsetSeconds = coords ? (coords.longitude / 15) * 3600 : 0;
  const localSolarSeconds = ((utcSeconds + lonOffsetSeconds) % SECONDS_PER_DAY + SECONDS_PER_DAY) % SECONDS_PER_DAY;
  const dayFraction = localSolarSeconds / SECONDS_PER_DAY;
  const dayAngle = 2 * Math.PI * dayFraction;
  const daySin = Math.sin(dayAngle);
  const dayCos = Math.cos(dayAngle);

  if (
    !coords ||
    !Number.isFinite(coords.latitude) ||
    !Number.isFinite(coords.longitude)
  ) {
    return {
      dayFraction,
      daySin,
      dayCos,
      solarElevationDeg: null,
      clearSkyProxy: null,
    };
  }

  // Fractional year gamma (radians)
  const gamma = (2 * Math.PI / 365) * (dayOfYear - 1 + (utcSeconds / 3600 - 12) / 24);
  const eqTimeMin =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const declRad =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const timeOffsetMin = eqTimeMin + 4 * coords.longitude;
  const trueSolarTimeMin = ((utcSeconds / 60 + timeOffsetMin) % 1440 + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;
  const hourAngleRad = hourAngleDeg * DEG_TO_RAD;
  const latRad = coords.latitude * DEG_TO_RAD;

  const sinZenith =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  const clampedSin = Math.max(-1, Math.min(1, sinZenith));
  const solarElevationDeg = Math.asin(clampedSin) * RAD_TO_DEG;
  const clearSkyProxy = Math.max(0, clampedSin);

  return {
    dayFraction,
    daySin,
    dayCos,
    solarElevationDeg,
    clearSkyProxy,
  };
}
