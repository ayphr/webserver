import type { SessionDeviceType, SessionLocation } from '@common';
import { normalizeCountryCode } from '@common';
import { TIMEZONE_COUNTRY } from '../../lib/timezoneCountry';

const regionDisplayNames = new Intl.DisplayNames(['en'], { type: 'region' });

const TIMEZONE_PATTERN = /^[A-Za-z0-9_+\-/]{1,64}$/;

const DEVICE_TYPES = new Set<SessionDeviceType>(['desktop', 'laptop', 'phone', 'tablet', 'tv', 'unknown']);

export function isSessionDeviceType(value: unknown): value is SessionDeviceType {
  return typeof value === 'string' && DEVICE_TYPES.has(value as SessionDeviceType);
}

function getCountryName(code: string): string | undefined {
  try {
    const name = regionDisplayNames.of(code);
    return name && name.toUpperCase() !== code ? name : undefined;
  } catch {
    return undefined;
  }
}

function isValidTimezone(timezone: string): boolean {
  if (!TIMEZONE_PATTERN.test(timezone)) return false;
  if (timezone === 'UTC' || timezone === 'GMT') return true;

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function extractRegionFromLocale(locale?: string): string | null {
  if (!locale) return null;

  try {
    const region = new Intl.Locale(locale).region;
    return region ? normalizeCountryCode(region) : null;
  } catch {
    return null;
  }
}

/**
 * Builds an approximate location from client-provided timezone and locale.
 * The timezone's trailing segment doubles as a city hint (e.g. `America/New_York`).
 */
export function resolveLocationFromClient(input: { timezone?: string; locale?: string }): SessionLocation {
  const location: SessionLocation = {};

  let country: string | null = null;

  const timezone = input.timezone?.trim();
  if (timezone && isValidTimezone(timezone)) {
    location.timezone = timezone;

    const segments = timezone.split('/');
    const city = segments[segments.length - 1]?.replaceAll('_', ' ');
    if (city && !city.startsWith('GMT') && !/^[+-]?\d/.test(city)) {
      location.city = city;
    }

    if (segments.length > 2) {
      location.region = segments[segments.length - 2]?.replaceAll('_', ' ');
    }

    country = normalizeCountryCode(TIMEZONE_COUNTRY[timezone] ?? '');
  }

  country ??= extractRegionFromLocale(input.locale);

  if (country) {
    location.country = country;
    location.countryName = getCountryName(country);
  }

  return location;
}

const BROWSER_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Edg(?:e|A|iOS)?\/(\d+)/, 'Edge'],
  [/OPR\/(\d+)|Opera\/(\d+)/, 'Opera'],
  [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
  [/Firefox\/(\d+)/, 'Firefox'],
  [/ CriOS\/(\d+)/, 'Chrome'],
  [/Chrome\/(\d+)/, 'Chrome'],
  [/Version\/(\d+).+Safari/, 'Safari'],
];

const OS_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Windows NT ([\d.]+)/, 'Windows'],
  [/Android ([\d.]+)/, 'Android'],
  [/(?:iPhone|iPad|iPod).*?OS ([\d_]+)/, 'iOS'],
  [/Mac OS X ([\d_]+)/, 'macOS'],
  [/Linux/, 'Linux'],
];

const TV_PATTERN = /\b(SmartTV|Smart-TV|HbbTV|NetCast|Viera|BRAVIA|Roku|CrKey|AFT[MNB]|AppleTV|GoogleTV)\b/i;
const TABLET_PATTERN = /iPad|Tablet|PlayBook|Silk|Kindle/i;
const ANDROID_PATTERN = /Android/i;
const MOBILE_ANDROID_PATTERN = /Mobile/i;
const PHONE_PATTERN = /Mobi|iPhone|iPod|Windows Phone|Android.*Mobile/i;

function detectBrowser(userAgent: string): string | undefined {
  for (const [pattern, name] of BROWSER_PATTERNS) {
    const match = pattern.exec(userAgent);
    const version = match?.[1] ?? match?.[2];
    if (match) {
      return version ? `${name} ${version}` : name;
    }
  }

  return undefined;
}

function detectOs(userAgent: string): string | undefined {
  for (const [pattern, name] of OS_PATTERNS) {
    const match = pattern.exec(userAgent);
    if (match) {
      const version = match[1]?.replaceAll('_', '.');
      return version ? `${name} ${version}` : name;
    }
  }

  return undefined;
}

function detectDeviceType(userAgent: string): SessionDeviceType | undefined {
  if (!userAgent) return undefined;

  if (TV_PATTERN.test(userAgent)) return 'tv';
  if (TABLET_PATTERN.test(userAgent)) return 'tablet';
  if (ANDROID_PATTERN.test(userAgent) && !MOBILE_ANDROID_PATTERN.test(userAgent)) return 'tablet';
  if (PHONE_PATTERN.test(userAgent)) return 'phone';
  return 'desktop';
}

export function parseUserAgent(userAgent?: string | null): {
  browser?: string;
  os?: string;
  deviceType?: SessionDeviceType;
} {
  if (!userAgent) return {};

  return {
    browser: detectBrowser(userAgent),
    os: detectOs(userAgent),
    deviceType: detectDeviceType(userAgent),
  };
}
