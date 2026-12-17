import type { DeviceSummary, DeviceUploadActivityDay } from '@common';
import { formatDeviceRelativeTime } from '../../lib/deviceActivity';
import { toDate } from '../../lib/date';
export type OverviewUploadDay = { key: string; label: string; count: number };

export function buildUploadActivity(activityData: DeviceUploadActivityDay[] | undefined): OverviewUploadDay[] {
  const counts = new Map((activityData ?? []).map((day) => [day.date, day.count]));
  const today = new Date();
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - index));
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const key = `${date.getFullYear()}-${month}-${day}`;
    return {
      key,
      label: date.toLocaleDateString(undefined, { weekday: 'short' }),
      count: counts.get(key) ?? 0,
    };
  });
}

export function latestDeviceReading(devices: DeviceSummary[]): Date | undefined {
  let latest: Date | undefined;
  for (const device of devices) {
    const candidate = device.latestDataPoint?.timestamp ?? device.lastUploadAt;
    if (!candidate) continue;
    const date = toDate(candidate);
    if (!latest || date.getTime() > latest.getTime()) latest = date;
  }
  return latest;
}

export function lastReadingLabel(value?: Date): string {
  if (!value) return 'No readings yet.';
  const relative = formatDeviceRelativeTime(value);
  return `Last reading ${relative === 'Just now' ? 'just now' : relative}.`;
}
