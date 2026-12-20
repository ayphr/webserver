import { describe, expect, test } from 'bun:test';
import type { DeviceSummary } from '@common';
import { deviceLastActivity, latestDeviceReading } from './overviewUtils';

function makeDevice(overrides: Partial<DeviceSummary> = {}): DeviceSummary {
  return {
    serial: 1,
    registeredAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as DeviceSummary;
}

describe('overviewUtils', () => {
  test('deviceLastActivity returns the newer timestamp between lastUploadAt and latestDataPoint', () => {
    const olderUpload = '2026-11-09T00:00:00.000Z'; // ~42d before 2026-12-21
    const newerReading = '2026-12-02T00:00:00.000Z'; // ~19d before 2026-12-21
    const device = makeDevice({
      lastUploadAt: olderUpload,
      latestDataPoint: { timestamp: newerReading },
    });

    expect(deviceLastActivity(device)?.toISOString()).toBe(newerReading);
    expect(latestDeviceReading([device])?.toISOString()).toBe(newerReading);
  });

  test('deviceLastActivity prefers lastUploadAt when it is newer than latestDataPoint', () => {
    const olderReading = '2026-11-09T00:00:00.000Z';
    const newerUpload = '2026-12-02T00:00:00.000Z';
    const device = makeDevice({
      lastUploadAt: newerUpload,
      latestDataPoint: { timestamp: olderReading },
    });

    expect(deviceLastActivity(device)?.toISOString()).toBe(newerUpload);
    expect(latestDeviceReading([device])?.toISOString()).toBe(newerUpload);
  });

  test('deviceLastActivity returns undefined when neither timestamp is present', () => {
    const device = makeDevice({ lastUploadAt: undefined, latestDataPoint: undefined });
    expect(deviceLastActivity(device)).toBeUndefined();
    expect(latestDeviceReading([device])).toBeUndefined();
  });
});
