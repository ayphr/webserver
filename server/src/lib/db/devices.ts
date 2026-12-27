import {
  DEVICE_CACHE, DEVICE_CACHE_TTL_SECONDS, DEVICE_LIST_CACHE, DEVICE_LIST_CACHE_TTL_SECONDS, DEVICE_STATS_CACHE,
  DEVICE_NEGATIVE_TTL_SECONDS,
  NONE,
  deviceCacheKey,
  deviceListCacheKey,
  deviceStatsCacheKey,
  getCollection,
  normalizeDateValues,
  trackMongoOperation,
  DEVICES_COLLECTION,
  DATA_POINTS_COLLECTION,
} from './internal';
import type { DeviceDocument, DevicePairing } from './internal';
import { deleteAlertsForSerial, deleteAlertsForTeamId } from './alerts';

import type {
  Device
} from '@common';
  
import { cacheDel, cacheGet, cacheSet } from '../cache';

export async function deleteDevicesForTeamId(teamId: string) {
  const devices = await getCollection('devices');

  // Collect serials before deleting so their cache entries can be dropped.
  trackMongoOperation('find', DEVICES_COLLECTION);
  const existing = await devices.find({ teamId }, { projection: { serial: 1, _id: 0 } }).toArray();

  trackMongoOperation('deleteMany', DEVICES_COLLECTION);
  await devices.deleteMany({ teamId });
  await deleteAlertsForTeamId(teamId);

  await cacheDel(
    DEVICE_CACHE,
    ...existing.map((device) => deviceCacheKey(device.serial)),
    deviceListCacheKey(teamId),
    deviceStatsCacheKey(teamId),
  );
}


export async function createDevice(device: DeviceDocument) {
  const devices = await getCollection('devices');
  const normalizedDevice = normalizeDateValues(device);
  trackMongoOperation('insertOne', DEVICES_COLLECTION);
  await devices.insertOne(normalizedDevice);

  await cacheDevice(normalizedDevice);
  // The owner's device list no longer matches.
  await cacheDel(DEVICE_LIST_CACHE, deviceListCacheKey(normalizedDevice.teamId));

  return normalizedDevice;
}

/**
 * Writes a device document into the cache. Used on creation and after uploads so
 * the hot upload path never has to re-read the device from MongoDB.
 */

export async function cacheDevice(device: DeviceDocument): Promise<void> {
  await cacheSet(DEVICE_CACHE, deviceCacheKey(device.serial), device, DEVICE_CACHE_TTL_SECONDS);
}


export async function getDeviceByTokenHash(tokenHash: string) {
  const devices = await getCollection('devices');
  trackMongoOperation('findOne', DEVICES_COLLECTION);
  return devices.findOne({ tokenHash });
}

export async function getDeviceBySerial(serial: number) {
  const cacheKey = deviceCacheKey(serial);
  const cached = await cacheGet<DeviceDocument | typeof NONE>(DEVICE_CACHE, cacheKey);

  if (cached === NONE) return null;
  if (cached) return cached;

  const devices = await getCollection('devices');
  trackMongoOperation('findOne', DEVICES_COLLECTION);
  const device = await devices.findOne({ serial });

  if (device) {
    await cacheSet(DEVICE_CACHE, cacheKey, device, DEVICE_CACHE_TTL_SECONDS);
  } else {
    // Short negative TTL keeps invalid-serial uploads from hammering MongoDB.
    await cacheSet(DEVICE_CACHE, cacheKey, NONE, DEVICE_NEGATIVE_TTL_SECONDS);
  }

  return device;
}


export async function getDevicesForTeamId(teamId: string) {
  const cacheKey = deviceListCacheKey(teamId);
  const cached = await cacheGet<DeviceDocument[]>(DEVICE_LIST_CACHE, cacheKey);
  if (cached) return cached;

  const devices = await getCollection('devices');
  trackMongoOperation('find', DEVICES_COLLECTION);
  const list = await devices.find({ teamId }).sort({ registeredAt: -1 }).toArray();

  await cacheSet(DEVICE_LIST_CACHE, cacheKey, list, DEVICE_LIST_CACHE_TTL_SECONDS);

  return list;
}

/** Drops only the per-owner statistics cache (counts / latest point). */
export async function invalidateDeviceStatsForOwner(teamId: string): Promise<void> {
  await cacheDel(DEVICE_STATS_CACHE, deviceStatsCacheKey(teamId));
}

/**
 * Drops the per-owner device list and statistics caches after a device is
 * added, removed, renamed or re-located.
 *
 * Telemetry uploads deliberately do not call this: they happen far more often
 * than the dashboard is read, so invalidating here would keep the keys cold
 * forever. New points reach readers on the next cache fill (bounded by TTL).
 */
export async function invalidateDeviceCachesForOwner(teamId: string): Promise<void> {
  await cacheDel(
    DEVICE_LIST_CACHE,
    deviceListCacheKey(teamId),
    deviceStatsCacheKey(teamId),
  );
}


export async function updateDeviceLastUpload(serial: number, when: Date) {
  const devices = await getCollection('devices');
  trackMongoOperation('updateOne', DEVICES_COLLECTION);
  await devices.updateOne({ serial }, { $set: { lastUploadAt: when } });
}

export async function updateDeviceToken(serial: number, tokenHash: string, tokenCreatedAt: Date) {
  const devices = await getCollection('devices');
  trackMongoOperation('updateOne', DEVICES_COLLECTION);
  await devices.updateOne({ serial }, { $set: { tokenHash, tokenCreatedAt } });
  await cacheDel(DEVICE_CACHE, deviceCacheKey(serial));
}

export async function updateDeviceLocation(serial: number, locationId: string) {
  const devices = await getCollection('devices');
  trackMongoOperation('updateOne', DEVICES_COLLECTION);
  await devices.updateOne({ serial }, { $set: { locationId } });
  await cacheDel(DEVICE_CACHE, deviceCacheKey(serial));
  const device = await devices.findOne({ serial });
  if (device?.teamId) {
    await cacheDel(DEVICE_LIST_CACHE, deviceListCacheKey(device.teamId));
  }
}

/** Strips the secret token fields before a device is returned to a client. */

export function toPublicDevice(device: DeviceDocument): Device {
  const publicDevice: Device & { tokenHash?: string; tokenCreatedAt?: Date } = { ...device };
  delete publicDevice.tokenHash;
  delete publicDevice.tokenCreatedAt;
  return publicDevice;
}


export async function createDevicePairing(pairing: DevicePairing) {
  const devicePairings = await getCollection('devicePairings');
  const normalized = normalizeDateValues(pairing);
  trackMongoOperation('insertOne', 'device_pairings');
  await devicePairings.insertOne(normalized);
  return normalized;
}

export async function getDevicePairingByCode(code: string) {
  const devicePairings = await getCollection('devicePairings');
  trackMongoOperation('findOne', 'device_pairings');
  return devicePairings.findOne({ code });
}

export async function markDevicePairingLinked(code: string, teamId: string, ownerUsername: string): Promise<boolean> {
  const devicePairings = await getCollection('devicePairings');
  trackMongoOperation('updateOne', 'device_pairings');
  const result = await devicePairings.updateOne(
    { code, linked: false },
    { $set: { linked: true, teamId, ownerUsername, linkedAt: new Date() } },
  );
  return result.modifiedCount > 0;
}

export async function markDevicePairingFetched(code: string) {
  const devicePairings = await getCollection('devicePairings');
  trackMongoOperation('deleteOne', 'device_pairings');
  await devicePairings.deleteOne({ code });
}

export async function updateDevice(
  serial: number,
  teamId: string,
  patch: {
    name?: string;
    locationId?: string;
    apiKeyPrefix?: string;
    tokenHash?: string;
    tokenCreatedAt?: Date;
    customMetrics?: Device['customMetrics'];
  },
): Promise<DeviceDocument | null> {
  const devices = await getCollection('devices');
  const updateFields: Record<string, unknown> = {};

  if (patch.name !== undefined) {
    updateFields.name = patch.name;
  }
  if (patch.locationId !== undefined) {
    updateFields.locationId = patch.locationId;
  }
  if (patch.apiKeyPrefix !== undefined) {
    updateFields.apiKeyPrefix = patch.apiKeyPrefix;
  }
  if (patch.tokenHash !== undefined) {
    updateFields.tokenHash = patch.tokenHash;
  }
  if (patch.tokenCreatedAt !== undefined) {
    updateFields.tokenCreatedAt = patch.tokenCreatedAt;
  }
  if (patch.customMetrics !== undefined) {
    updateFields.customMetrics = patch.customMetrics;
  }

  if (Object.keys(updateFields).length === 0) {
    return getDeviceBySerial(serial);
  }

  trackMongoOperation('findOneAndUpdate', DEVICES_COLLECTION);
  const updated = await devices.findOneAndUpdate(
    { serial, teamId },
    { $set: updateFields },
    { returnDocument: 'after' },
  );

  if (updated) {
    await cacheSet(DEVICE_CACHE, deviceCacheKey(serial), updated, DEVICE_CACHE_TTL_SECONDS);
    await invalidateDeviceCachesForOwner(teamId);
  }

  return updated;
}

export async function unlinkDevice(serial: number, teamId: string): Promise<boolean> {
  const devices = await getCollection('devices');
  trackMongoOperation('deleteOne', DEVICES_COLLECTION);
  const result = await devices.deleteOne({ serial, teamId });

  if (result.deletedCount > 0) {
    const dataPoints = await getCollection('dataPoints');
    trackMongoOperation('deleteMany', DATA_POINTS_COLLECTION);
    await dataPoints.deleteMany({ deviceSerial: serial });
    await deleteAlertsForSerial(serial, teamId);

    await cacheDel(
      DEVICE_CACHE,
      deviceCacheKey(serial),
      deviceListCacheKey(teamId),
      deviceStatsCacheKey(teamId),
    );
    return true;
  }

  return false;
}
