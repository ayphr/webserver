import { randomBytes, randomInt } from 'node:crypto';
import {
  MAX_CUSTOM_METRICS_PER_DEVICE,
  VIRTUAL_SERIAL_MAX,
  VIRTUAL_SERIAL_MIN,
  type CustomMetricDefinition,
  type DataPoint,
  type VirtualDeviceMqttInfo,
} from '@common';
import {
  MQTT_ENABLED,
  MQTT_HOST,
  MQTT_PORT,
  MQTT_PUBLIC_HOST,
  MQTT_PUBLIC_PORT,
  MQTT_PUBLIC_TLS,
} from '../env';
import { getDeviceBySerial } from './db';

const VIRTUAL_API_KEY_PREFIX = 'ayphr_vk_';

export function generateVirtualApiKey(): string {
  return `${VIRTUAL_API_KEY_PREFIX}${randomBytes(16).toString('hex')}`;
}

export function getVirtualApiKeyPrefix(apiKey: string): string {
  return `${apiKey.slice(0, VIRTUAL_API_KEY_PREFIX.length + 8)}…`;
}

export function getMqttTopicForSerial(serial: number): string {
  return `ayphr/devices/${serial}/telemetry`;
}

export function getMqttConnectionInfo(serial: number): VirtualDeviceMqttInfo {
  const host = MQTT_PUBLIC_HOST || (MQTT_HOST === '0.0.0.0' ? 'localhost' : MQTT_HOST);
  return {
    enabled: MQTT_ENABLED,
    host,
    port: MQTT_PUBLIC_HOST ? MQTT_PUBLIC_PORT : MQTT_PORT,
    tls: MQTT_PUBLIC_TLS,
    topic: getMqttTopicForSerial(serial),
  };
}

/** Allocates a random collision-free serial in the reserved virtual device range. */
export async function allocateVirtualSerial(): Promise<number> {
  const rangeSize = VIRTUAL_SERIAL_MAX - VIRTUAL_SERIAL_MIN + 1;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const candidate = VIRTUAL_SERIAL_MIN + randomInt(0, rangeSize);
    const existing = await getDeviceBySerial(candidate);
    if (!existing) return candidate;
  }
  throw new Error('Could not allocate a unique virtual device serial');
}

/**
 * Merges newly observed custom metric keys from ingested telemetry into a
 * device's customMetrics list without exceeding MAX_CUSTOM_METRICS_PER_DEVICE.
 * Returns the updated list if new keys were added, otherwise null.
 */
export function mergeDiscoveredCustomMetrics(
  existing: CustomMetricDefinition[] | undefined,
  points: DataPoint[],
): CustomMetricDefinition[] | null {
  const current = existing ? [...existing] : [];
  const knownKeys = new Set(current.map((m) => m.key));
  let changed = false;

  for (const point of points) {
    if (!point.metrics) continue;
    for (const [key, value] of Object.entries(point.metrics)) {
      if (value === null || value === undefined) continue;
      if (knownKeys.has(key)) continue;
      if (current.length >= MAX_CUSTOM_METRICS_PER_DEVICE) break;
      knownKeys.add(key);
      current.push({ key });
      changed = true;
    }
  }

  return changed ? current : null;
}

/** Extracts a bearer or X-API-Key token from an incoming HTTP request. */
export function extractApiKeyFromRequest(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (auth) {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  const headerKey = request.headers.get('x-api-key');
  if (headerKey?.trim()) return headerKey.trim();
  return null;
}
