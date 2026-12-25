import { CREDIT_TIMEZONE } from '@common';
import type {
  Team,
  TeamBusiestDay,
  TeamDeviceRollupEntry,
  TeamDeviceStat,
  TeamLocationStat,
  TeamMetricAccumulator,
  TeamMetricSummary,
  TeamMonthlyCount,
  TeamMonthlyRollup,
  TeamPlatformActivity,
  TeamStatExtreme,
  TeamStatsPayload,
  TeamStatsPeriod,
  TeamYearInReviewPayload,
} from '@common';
import {
  ALERTS_COLLECTION,
  CREDIT_TRANSACTIONS_COLLECTION,
  DATA_POINTS_COLLECTION,
  DEVICES_COLLECTION,
  INTEGRATIONS_COLLECTION,
  LOCATIONS_COLLECTION,
  SAVED_FORECASTS_COLLECTION,
  SAVED_QUERIES_COLLECTION,
  TEAM_MONTHLY_STATS_COLLECTION,
  TEAM_STATS_CACHE,
  TEAM_STATS_CACHE_TTL_SECONDS,
  getCollection,
  teamStatsCacheKey,
  teamYearInReviewCacheKey,
  trackMongoOperation,
  type DeviceDocument,
} from './internal';
import { cacheGet, cacheSet } from '../cache';
import { getTeamMembers } from './teams';

type DeviceMeta = {
  serial: number;
  name?: string;
  locationId?: string;
  locationName?: string;
  registeredAt: Date;
  lastUploadAt?: Date;
};

type CompactExtremeDoc = {
  value?: number | null;
  timestamp?: Date | string | null;
  deviceSerial?: number;
};

const inFlightRollupRefreshes = new Map<string, Promise<TeamMonthlyRollup[]>>();

export function normalizeTimezone(raw?: string | null): string {
  const candidate = (raw ?? '').trim();
  if (!candidate) return 'UTC';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function isTeamStatsPeriod(value: unknown): value is TeamStatsPeriod {
  return value === '30d' || value === '90d' || value === 'year' || value === 'all';
}

function emptyAccumulator(): TeamMetricAccumulator {
  return { min: null, max: null, sum: 0, count: 0 };
}

function toMetricSummary(acc: TeamMetricAccumulator): TeamMetricSummary {
  return {
    min: acc.min,
    max: acc.max,
    average: acc.count > 0 ? acc.sum / acc.count : null,
  };
}

function pickExtreme(
  current: TeamStatExtreme | null,
  candidate: TeamStatExtreme | null,
  mode: 'min' | 'max',
): TeamStatExtreme | null {
  if (!candidate) return current;
  if (!current) return candidate;
  if (mode === 'min') {
    return candidate.value < current.value ? candidate : current;
  }
  return candidate.value > current.value ? candidate : current;
}

export function mergeMetricAccumulators(
  a: TeamMetricAccumulator,
  b: TeamMetricAccumulator,
): TeamMetricAccumulator {
  return {
    min: pickExtreme(a.min, b.min, 'min'),
    max: pickExtreme(a.max, b.max, 'max'),
    sum: a.sum + b.sum,
    count: a.count + b.count,
  };
}

function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function formatMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function toExtreme(
  doc: CompactExtremeDoc | undefined,
  metaBySerial: Map<number, DeviceMeta>,
): TeamStatExtreme | null {
  if (!doc || typeof doc.deviceSerial !== 'number') return null;
  if (typeof doc.value !== 'number' || !Number.isFinite(doc.value)) return null;
  const iso = toIsoString(doc.timestamp);
  if (!iso) return null;
  const meta = metaBySerial.get(doc.deviceSerial);
  return {
    value: doc.value,
    timestamp: iso,
    deviceSerial: doc.deviceSerial,
    ...(meta?.name ? { deviceName: meta.name } : {}),
    ...(meta?.locationId ? { locationId: meta.locationId } : {}),
    ...(meta?.locationName ? { locationName: meta.locationName } : {}),
  };
}

/**
 * Pure reducer that merges monthly rollup snapshots into combined totals,
 * extremes, device/location breakdowns, and monthly series.
 */
export function mergeMonthlyRollups(
  rollups: TeamMonthlyRollup[],
  allDevices: DeviceMeta[],
): {
  totalDataPoints: number;
  activeDays: number;
  avgPerDay: number;
  busiestDay: TeamBusiestDay | null;
  metrics: {
    temperature: TeamMetricSummary;
    humidity: TeamMetricSummary;
    airPressure: TeamMetricSummary;
  };
  devices: TeamDeviceStat[];
  topDevice: TeamDeviceStat | null;
  longestRunningDevice: TeamDeviceStat | null;
  topLocation: TeamLocationStat | null;
  monthlyCounts: TeamMonthlyCount[];
  warmestMonth: { month: string; average: number } | null;
  coolestMonth: { month: string; average: number } | null;
  creditsSpent: number;
  from: string | null;
  to: string | null;
  monthsCovered: string[];
} {
  let totalDataPoints = 0;
  let activeDays = 0;
  let creditsSpent = 0;
  let busiestDay: TeamBusiestDay | null = null;
  let tempAcc = emptyAccumulator();
  let humAcc = emptyAccumulator();
  let pressAcc = emptyAccumulator();
  let from: string | null = null;
  let to: string | null = null;

  const deviceTotals = new Map<number, TeamDeviceRollupEntry>();
  const locationTotals = new Map<string, { id: string; name: string; count: number; tempSum: number; tempCount: number }>();
  const monthBuckets = new Map<string, { count: number; tempSum: number; tempCount: number }>();

  const metaBySerial = new Map(allDevices.map((d) => [d.serial, d]));

  for (const rollup of rollups) {
    totalDataPoints += rollup.totalPoints;
    activeDays += rollup.activeDays;
    creditsSpent += rollup.creditsSpent ?? 0;
    if (rollup.busiestDay && (!busiestDay || rollup.busiestDay.count > busiestDay.count)) {
      busiestDay = rollup.busiestDay;
    }
    tempAcc = mergeMetricAccumulators(tempAcc, rollup.temperature);
    humAcc = mergeMetricAccumulators(humAcc, rollup.humidity);
    pressAcc = mergeMetricAccumulators(pressAcc, rollup.airPressure);

    if (rollup.firstAt && (!from || rollup.firstAt < from)) from = rollup.firstAt;
    if (rollup.lastAt && (!to || rollup.lastAt > to)) to = rollup.lastAt;

    const monthKey = formatMonthKey(rollup.year, rollup.month);
    const existingMonth = monthBuckets.get(monthKey) ?? { count: 0, tempSum: 0, tempCount: 0 };
    existingMonth.count += rollup.totalPoints;
    existingMonth.tempSum += rollup.temperature.sum;
    existingMonth.tempCount += rollup.temperature.count;
    monthBuckets.set(monthKey, existingMonth);

    for (const dev of rollup.devices) {
      const liveMeta = metaBySerial.get(dev.serial);
      const prev = deviceTotals.get(dev.serial) ?? {
        serial: dev.serial,
        name: liveMeta?.name ?? dev.name,
        locationId: liveMeta?.locationId ?? dev.locationId,
        locationName: liveMeta?.locationName ?? dev.locationName,
        count: 0,
        tempSum: 0,
        tempCount: 0,
      };
      prev.count += dev.count;
      prev.tempSum += dev.tempSum;
      prev.tempCount += dev.tempCount;
      deviceTotals.set(dev.serial, prev);

      const locId = liveMeta?.locationId ?? dev.locationId;
      const locName = liveMeta?.locationName ?? dev.locationName;
      if (locId && locName) {
        const prevLoc = locationTotals.get(locId) ?? {
          id: locId,
          name: locName,
          count: 0,
          tempSum: 0,
          tempCount: 0,
        };
        prevLoc.count += dev.count;
        prevLoc.tempSum += dev.tempSum;
        prevLoc.tempCount += dev.tempCount;
        locationTotals.set(locId, prevLoc);
      }
    }
  }

  const devices: TeamDeviceStat[] = [...deviceTotals.values()]
    .map((entry) => {
      const meta = metaBySerial.get(entry.serial);
      return {
        serial: entry.serial,
        ...(entry.name ? { name: entry.name } : {}),
        ...(entry.locationId ? { locationId: entry.locationId } : {}),
        ...(entry.locationName ? { locationName: entry.locationName } : {}),
        count: entry.count,
        sharePct: totalDataPoints > 0 ? Number(((entry.count / totalDataPoints) * 100).toFixed(1)) : 0,
        registeredAt: meta ? meta.registeredAt.toISOString() : (from ?? new Date().toISOString()),
        ...(meta?.lastUploadAt ? { lastUploadAt: meta.lastUploadAt.toISOString() } : {}),
      };
    })
    .sort((a, b) => b.count - a.count);

  const topDevice = devices[0] ?? null;

  const longestRunningDevice = allDevices.length > 0
    ? [...allDevices]
        .sort((a, b) => a.registeredAt.getTime() - b.registeredAt.getTime())
        .map((meta): TeamDeviceStat => {
          const matched = deviceTotals.get(meta.serial);
          const count = matched?.count ?? 0;
          return {
            serial: meta.serial,
            ...(meta.name ? { name: meta.name } : {}),
            ...(meta.locationId ? { locationId: meta.locationId } : {}),
            ...(meta.locationName ? { locationName: meta.locationName } : {}),
            count,
            sharePct: totalDataPoints > 0 ? Number(((count / totalDataPoints) * 100).toFixed(1)) : 0,
            registeredAt: meta.registeredAt.toISOString(),
            ...(meta.lastUploadAt ? { lastUploadAt: meta.lastUploadAt.toISOString() } : {}),
          };
        })[0] ?? null
    : null;

  const topLocationEntry = [...locationTotals.values()].sort((a, b) => b.count - a.count)[0] ?? null;
  const topLocation: TeamLocationStat | null = topLocationEntry
    ? {
        id: topLocationEntry.id,
        name: topLocationEntry.name,
        count: topLocationEntry.count,
        sharePct: totalDataPoints > 0 ? Number(((topLocationEntry.count / totalDataPoints) * 100).toFixed(1)) : 0,
        avgTemp: topLocationEntry.tempCount > 0 ? topLocationEntry.tempSum / topLocationEntry.tempCount : null,
      }
    : null;

  const monthlyCounts: TeamMonthlyCount[] = [...monthBuckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, bucket]) => ({
      month,
      count: bucket.count,
      avgTemp: bucket.tempCount > 0 ? bucket.tempSum / bucket.tempCount : null,
    }));

  const monthsWithTemp = monthlyCounts.filter((m): m is TeamMonthlyCount & { avgTemp: number } => m.avgTemp !== null);
  const warmest = monthsWithTemp.length > 0
    ? monthsWithTemp.reduce((best, item) => (item.avgTemp > best.avgTemp ? item : best))
    : null;
  const coolest = monthsWithTemp.length > 0
    ? monthsWithTemp.reduce((best, item) => (item.avgTemp < best.avgTemp ? item : best))
    : null;

  return {
    totalDataPoints,
    activeDays,
    avgPerDay: activeDays > 0 ? Math.round(totalDataPoints / activeDays) : 0,
    busiestDay,
    metrics: {
      temperature: toMetricSummary(tempAcc),
      humidity: toMetricSummary(humAcc),
      airPressure: toMetricSummary(pressAcc),
    },
    devices,
    topDevice,
    longestRunningDevice,
    topLocation,
    monthlyCounts,
    warmestMonth: warmest ? { month: warmest.month, average: warmest.avgTemp } : null,
    coolestMonth: coolest ? { month: coolest.month, average: coolest.avgTemp } : null,
    creditsSpent: Math.round(creditsSpent),
    from,
    to,
    monthsCovered: monthlyCounts.map((m) => m.month),
  };
}

async function loadTeamDevicesAndLocations(teamId: string): Promise<{
  devices: DeviceMeta[];
  locationsCount: number;
}> {
  const [devicesCol, locationsCol] = await Promise.all([
    getCollection('devices'),
    getCollection('locations'),
  ]);
  trackMongoOperation('find', DEVICES_COLLECTION);
  trackMongoOperation('find', LOCATIONS_COLLECTION);

  const [deviceDocs, locationDocs] = await Promise.all([
    devicesCol.find({ teamId }).toArray(),
    locationsCol.find({ teamId }).toArray(),
  ]);

  const locationNames = new Map(locationDocs.map((loc) => [loc.id, loc.name]));

  const devices: DeviceMeta[] = deviceDocs.map((doc: DeviceDocument) => ({
    serial: doc.serial,
    ...(doc.name ? { name: doc.name } : {}),
    ...(doc.locationId ? { locationId: doc.locationId } : {}),
    ...(doc.locationId && locationNames.has(doc.locationId)
      ? { locationName: locationNames.get(doc.locationId) }
      : {}),
    registeredAt: doc.registeredAt instanceof Date ? doc.registeredAt : new Date(doc.registeredAt),
    ...(doc.lastUploadAt
      ? { lastUploadAt: doc.lastUploadAt instanceof Date ? doc.lastUploadAt : new Date(doc.lastUploadAt) }
      : {}),
  }));

  return { devices, locationsCount: locationDocs.length };
}

async function loadPlatformActivity(
  teamId: string,
  devicesCount: number,
  locationsCount: number,
  range?: { since?: Date; until?: Date },
  includeCreditsFromTx = true,
): Promise<TeamPlatformActivity> {
  const [queriesCol, forecastsCol, alertsCol, integrationsCol, members] = await Promise.all([
    getCollection('savedQueries'),
    getCollection('savedForecasts'),
    getCollection('alerts'),
    getCollection('integrations'),
    getTeamMembers(teamId),
  ]);

  const dateFilter = (field: string): Record<string, unknown> => {
    if (!range?.since && !range?.until) return {};
    const cond: Record<string, unknown> = {};
    if (range.since) cond.$gte = range.since;
    if (range.until) cond.$lte = range.until;
    return { [field]: cond };
  };

  trackMongoOperation('countDocuments', SAVED_QUERIES_COLLECTION);
  trackMongoOperation('countDocuments', SAVED_FORECASTS_COLLECTION);
  trackMongoOperation('countDocuments', ALERTS_COLLECTION);
  trackMongoOperation('countDocuments', INTEGRATIONS_COLLECTION);

  const creditsPromise = includeCreditsFromTx
    ? (async () => {
        const creditTxCol = await getCollection('creditTransactions');
        trackMongoOperation('aggregate', CREDIT_TRANSACTIONS_COLLECTION);
        const rows = await creditTxCol
          .aggregate<{ total: number }>([
            { $match: { teamId, kind: 'charge', ...dateFilter('createdAt') } },
            { $group: { _id: null, total: { $sum: '$amount' } } },
          ])
          .toArray();
        return Math.round(rows[0]?.total ?? 0);
      })()
    : Promise.resolve(0);

  const [savedQueries, savedForecasts, alertsConfigured, alertsFiring, integrations, creditsSpent] = await Promise.all([
    queriesCol.countDocuments({ teamId, ...dateFilter('savedAt') }),
    forecastsCol.countDocuments({ teamId, ...dateFilter('savedAt') }),
    alertsCol.countDocuments({ teamId }),
    alertsCol.countDocuments({ teamId, firing: true }),
    integrationsCol.countDocuments({ teamId }),
    creditsPromise,
  ]);

  return {
    savedQueries,
    savedForecasts,
    alertsConfigured,
    alertsFiring,
    integrations,
    creditsSpent,
    membersCount: members.length,
    devicesCount,
    locationsCount,
  };
}

type RangeAggregateRow = {
  summary: Array<{
    totalPoints: number;
    firstAt?: Date;
    lastAt?: Date;
    tempSum: number;
    tempCount: number;
    humSum: number;
    humCount: number;
    pressSum: number;
    pressCount: number;
  }>;
  tempMin: CompactExtremeDoc[];
  tempMax: CompactExtremeDoc[];
  humMin: CompactExtremeDoc[];
  humMax: CompactExtremeDoc[];
  pressMin: CompactExtremeDoc[];
  pressMax: CompactExtremeDoc[];
  daily: Array<{ _id: string; count: number }>;
  monthly: Array<{ _id: string; count: number; tempSum: number; tempCount: number }>;
  devices: Array<{ _id: number; count: number; tempSum: number; tempCount: number }>;
};

function extremeFacetBranch(field: 'temperature' | 'humidity' | 'airPressure', direction: 1 | -1) {
  return [
    { $match: { [field]: { $type: 'number' } } },
    { $sort: { [field]: direction } },
    { $limit: 1 },
    { $project: { _id: 0, value: `$${field}`, timestamp: 1, deviceSerial: 1 } },
  ];
}

async function aggregateDataPointsRange(
  serials: number[],
  devices: DeviceMeta[],
  timezone: string,
  range?: { since?: Date; until?: Date; localMonth?: string },
): Promise<Omit<TeamMonthlyRollup, 'teamId' | 'year' | 'month' | 'updatedAt'> & { monthlyCounts: TeamMonthlyCount[] }> {
  const empty = {
    timezone,
    totalPoints: 0,
    activeDays: 0,
    busiestDay: null,
    temperature: emptyAccumulator(),
    humidity: emptyAccumulator(),
    airPressure: emptyAccumulator(),
    devices: [],
    firstAt: null,
    lastAt: null,
    monthlyCounts: [],
  };

  if (serials.length === 0) return empty;

  const match: Record<string, unknown> = { deviceSerial: { $in: serials } };
  if (range?.since || range?.until) {
    const ts: Record<string, Date> = {};
    if (range.since) ts.$gte = range.since;
    if (range.until) ts.$lte = range.until;
    match.timestamp = ts;
  }

  const pipeline: Record<string, unknown>[] = [
    { $match: match },
    {
      $project: {
        deviceSerial: 1,
        timestamp: 1,
        temperature: 1,
        humidity: 1,
        airPressure: 1,
      },
    },
  ];
  if (range?.localMonth) {
    pipeline.push({
      $match: {
        $expr: {
          $eq: [
            { $dateToString: { format: '%Y-%m', date: '$timestamp', timezone } },
            range.localMonth,
          ],
        },
      },
    });
  }

  const dataPoints = await getCollection('dataPoints');
  trackMongoOperation('aggregate', DATA_POINTS_COLLECTION);

  const rows = await dataPoints
    .aggregate<RangeAggregateRow>(
      [
        ...pipeline,
        {
          $facet: {
            summary: [
              {
                $group: {
                  _id: null,
                  totalPoints: { $sum: 1 },
                  firstAt: { $min: '$timestamp' },
                  lastAt: { $max: '$timestamp' },
                  tempSum: { $sum: { $cond: [{ $isNumber: '$temperature' }, '$temperature', 0] } },
                  tempCount: { $sum: { $cond: [{ $isNumber: '$temperature' }, 1, 0] } },
                  humSum: { $sum: { $cond: [{ $isNumber: '$humidity' }, '$humidity', 0] } },
                  humCount: { $sum: { $cond: [{ $isNumber: '$humidity' }, 1, 0] } },
                  pressSum: { $sum: { $cond: [{ $isNumber: '$airPressure' }, '$airPressure', 0] } },
                  pressCount: { $sum: { $cond: [{ $isNumber: '$airPressure' }, 1, 0] } },
                },
              },
            ],
            tempMin: extremeFacetBranch('temperature', 1),
            tempMax: extremeFacetBranch('temperature', -1),
            humMin: extremeFacetBranch('humidity', 1),
            humMax: extremeFacetBranch('humidity', -1),
            pressMin: extremeFacetBranch('airPressure', 1),
            pressMax: extremeFacetBranch('airPressure', -1),
            daily: [
              {
                $group: {
                  _id: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp', timezone } },
                  count: { $sum: 1 },
                },
              },
            ],
            monthly: [
              {
                $group: {
                  _id: { $dateToString: { format: '%Y-%m', date: '$timestamp', timezone } },
                  count: { $sum: 1 },
                  tempSum: { $sum: { $cond: [{ $isNumber: '$temperature' }, '$temperature', 0] } },
                  tempCount: { $sum: { $cond: [{ $isNumber: '$temperature' }, 1, 0] } },
                },
              },
              { $sort: { _id: 1 } },
            ],
            devices: [
              {
                $group: {
                  _id: '$deviceSerial',
                  count: { $sum: 1 },
                  tempSum: { $sum: { $cond: [{ $isNumber: '$temperature' }, '$temperature', 0] } },
                  tempCount: { $sum: { $cond: [{ $isNumber: '$temperature' }, 1, 0] } },
                },
              },
            ],
          },
        },
      ],
      { allowDiskUse: true },
    )
    .toArray();

  const result = rows[0];
  const summary = result?.summary[0];
  if (!summary || summary.totalPoints === 0) return empty;

  const metaBySerial = new Map(devices.map((d) => [d.serial, d]));
  const daily = result?.daily ?? [];
  const busiest = daily.length > 0
    ? daily.reduce((best, item) => (item.count > best.count ? item : best))
    : null;

  return {
    timezone,
    totalPoints: summary.totalPoints,
    activeDays: daily.length,
    busiestDay: busiest ? { date: busiest._id, count: busiest.count } : null,
    temperature: {
      min: toExtreme(result?.tempMin[0], metaBySerial),
      max: toExtreme(result?.tempMax[0], metaBySerial),
      sum: summary.tempSum,
      count: summary.tempCount,
    },
    humidity: {
      min: toExtreme(result?.humMin[0], metaBySerial),
      max: toExtreme(result?.humMax[0], metaBySerial),
      sum: summary.humSum,
      count: summary.humCount,
    },
    airPressure: {
      min: toExtreme(result?.pressMin[0], metaBySerial),
      max: toExtreme(result?.pressMax[0], metaBySerial),
      sum: summary.pressSum,
      count: summary.pressCount,
    },
    devices: (result?.devices ?? []).map((entry) => {
      const meta = metaBySerial.get(entry._id);
      return {
        serial: entry._id,
        ...(meta?.name ? { name: meta.name } : {}),
        ...(meta?.locationId ? { locationId: meta.locationId } : {}),
        ...(meta?.locationName ? { locationName: meta.locationName } : {}),
        count: entry.count,
        tempSum: entry.tempSum,
        tempCount: entry.tempCount,
      };
    }),
    firstAt: toIsoString(summary.firstAt),
    lastAt: toIsoString(summary.lastAt),
    monthlyCounts: (result?.monthly ?? []).map((m) => ({
      month: m._id,
      count: m.count,
      avgTemp: m.tempCount > 0 ? m.tempSum / m.tempCount : null,
    })),
  };
}

/**
 * Refreshes `team_monthly_stats` rollup documents from currently retained
 * `dataPoints`. Already-finalized past months are skipped, concurrent calls
 * share one in-flight refresh, and optional `targetYear` bounds the index scan.
 */
export async function refreshTeamMonthlyRollups(
  teamId: string,
  devices: DeviceMeta[],
  timezone: string,
  targetYear?: number,
): Promise<TeamMonthlyRollup[]> {
  const flightKey = `${teamId}:${timezone}:${targetYear ?? 'all'}`;
  const existingFlight = inFlightRollupRefreshes.get(flightKey);
  if (existingFlight) return existingFlight;

  const task = (async (): Promise<TeamMonthlyRollup[]> => {
    const rollupsCol = await getCollection('teamMonthlyStats');
    const serials = devices.map((d) => d.serial);

    trackMongoOperation('find', TEAM_MONTHLY_STATS_COLLECTION);
    const existingAll = await rollupsCol.find({ teamId }).sort({ year: 1, month: 1 }).toArray();
    const existingByMonth = new Map<string, TeamMonthlyRollup>(
      existingAll.map((doc) => [formatMonthKey(doc.year, doc.month), doc]),
    );

    if (serials.length > 0) {
      const dataPoints = await getCollection('dataPoints');
      const match: Record<string, unknown> = { deviceSerial: { $in: serials } };
      if (targetYear !== undefined) {
        match.timestamp = {
          $gte: new Date(Date.UTC(targetYear, 0, 1) - 86_400_000),
          $lte: new Date(Date.UTC(targetYear + 1, 0, 1) + 86_400_000),
        };
      }

      trackMongoOperation('aggregate', DATA_POINTS_COLLECTION);
      const monthsPresent = await dataPoints
        .aggregate<{ _id: { year: number; month: number } }>(
          [
            { $match: match },
            { $project: { timestamp: 1 } },
            {
              $group: {
                _id: {
                  year: { $year: { date: '$timestamp', timezone } },
                  month: { $month: { date: '$timestamp', timezone } },
                },
              },
            },
            { $sort: { '_id.year': 1, '_id.month': 1 } },
          ],
          { allowDiskUse: true },
        )
        .toArray();

      const now = new Date();
      const startOfCurrentMonthUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);

      for (const row of monthsPresent) {
        const { year, month } = row._id;
        if (targetYear !== undefined && year !== targetYear) continue;

        const monthStart = new Date(Date.UTC(year, month - 1, 1) - 86_400_000);
        const monthEnd = new Date(Date.UTC(year, month, 1) + 86_400_000);
        const exactMonthPrefix = formatMonthKey(year, month);
        const existing = existingByMonth.get(exactMonthPrefix);

        // Skip re-aggregating completed past months that already have a finalized rollup.
        if (
          existing &&
          existing.totalPoints > 0 &&
          monthEnd.getTime() < startOfCurrentMonthUtcMs &&
          existing.updatedAt instanceof Date &&
          existing.updatedAt.getTime() > monthEnd.getTime()
        ) {
          continue;
        }

        const agg = await aggregateDataPointsRange(serials, devices, timezone, {
          since: monthStart,
          until: monthEnd,
          localMonth: exactMonthPrefix,
        });
        const monthEntry = agg.monthlyCounts.find((m) => m.month === exactMonthPrefix);
        if (!monthEntry || monthEntry.count === 0) continue;

        const liveWins = !existing || agg.totalPoints >= existing.totalPoints;
        const merged: TeamMonthlyRollup = {
          teamId,
          year,
          month,
          timezone,
          totalPoints: liveWins ? agg.totalPoints : existing.totalPoints,
          activeDays: liveWins ? agg.activeDays : Math.max(agg.activeDays, existing.activeDays),
          busiestDay: (() => {
            if (!existing?.busiestDay) return agg.busiestDay;
            if (!agg.busiestDay) return existing.busiestDay;
            return agg.busiestDay.count >= existing.busiestDay.count ? agg.busiestDay : existing.busiestDay;
          })(),
          temperature: existing
            ? {
                min: pickExtreme(existing.temperature.min, agg.temperature.min, 'min'),
                max: pickExtreme(existing.temperature.max, agg.temperature.max, 'max'),
                sum: liveWins ? agg.temperature.sum : existing.temperature.sum,
                count: liveWins ? agg.temperature.count : existing.temperature.count,
              }
            : agg.temperature,
          humidity: existing
            ? {
                min: pickExtreme(existing.humidity.min, agg.humidity.min, 'min'),
                max: pickExtreme(existing.humidity.max, agg.humidity.max, 'max'),
                sum: liveWins ? agg.humidity.sum : existing.humidity.sum,
                count: liveWins ? agg.humidity.count : existing.humidity.count,
              }
            : agg.humidity,
          airPressure: existing
            ? {
                min: pickExtreme(existing.airPressure.min, agg.airPressure.min, 'min'),
                max: pickExtreme(existing.airPressure.max, agg.airPressure.max, 'max'),
                sum: liveWins ? agg.airPressure.sum : existing.airPressure.sum,
                count: liveWins ? agg.airPressure.count : existing.airPressure.count,
              }
            : agg.airPressure,
          devices: liveWins ? agg.devices : existing.devices,
          firstAt: (() => {
            if (!existing?.firstAt) return agg.firstAt;
            if (!agg.firstAt) return existing.firstAt;
            return agg.firstAt < existing.firstAt ? agg.firstAt : existing.firstAt;
          })(),
          lastAt: (() => {
            if (!existing?.lastAt) return agg.lastAt;
            if (!agg.lastAt) return existing.lastAt;
            return agg.lastAt > existing.lastAt ? agg.lastAt : existing.lastAt;
          })(),
          updatedAt: new Date(),
        };

        trackMongoOperation('updateOne', TEAM_MONTHLY_STATS_COLLECTION);
        await rollupsCol.updateOne(
          { teamId, year, month },
          { $set: merged },
          { upsert: true },
        );
        existingByMonth.set(exactMonthPrefix, {
          ...merged,
          ...(existing?.creditsSpent !== undefined ? { creditsSpent: existing.creditsSpent } : {}),
        });
      }
    }

    return [...existingByMonth.values()].sort((a, b) =>
      a.year !== b.year ? a.year - b.year : a.month - b.month,
    );
  })();

  inFlightRollupRefreshes.set(flightKey, task);
  try {
    return await task;
  } finally {
    inFlightRollupRefreshes.delete(flightKey);
  }
}

const creditMonthPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CREDIT_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
});

/**
 * Atomically increments the persistent monthly `creditsSpent` counter for a
 * team in `CREDIT_TIMEZONE` so `year`, `all`, and Year in Review stats stay
 * accurate after `credit_transactions` documents expire at 90 days.
 */
export async function incrementTeamCreditsSpent(
  teamId: string,
  amount: number,
  at: Date = new Date(),
): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) return;

  const parts = Object.fromEntries(
    creditMonthPartsFormatter.formatToParts(at).map((part) => [part.type, part.value]),
  );
  const year = Number(parts.year);
  const month = Number(parts.month);
  if (!Number.isInteger(year) || !Number.isInteger(month)) return;

  const rollupsCol = await getCollection('teamMonthlyStats');
  trackMongoOperation('updateOne', TEAM_MONTHLY_STATS_COLLECTION);
  await rollupsCol.updateOne(
    { teamId, year, month },
    {
      $inc: { creditsSpent: amount },
      $set: { updatedAt: new Date() },
      $setOnInsert: {
        teamId,
        year,
        month,
        timezone: CREDIT_TIMEZONE,
        totalPoints: 0,
        activeDays: 0,
        busiestDay: null,
        temperature: emptyAccumulator(),
        humidity: emptyAccumulator(),
        airPressure: emptyAccumulator(),
        devices: [],
        firstAt: null,
        lastAt: null,
      },
    },
    { upsert: true },
  );
}

export async function getTeamStats(
  team: Team,
  period: TeamStatsPeriod,
  rawTimezone?: string,
): Promise<TeamStatsPayload> {
  const timezone = normalizeTimezone(rawTimezone);
  const key = teamStatsCacheKey(team.id, period, timezone);
  const cached = await cacheGet<TeamStatsPayload>(TEAM_STATS_CACHE, key);
  if (cached) return cached;

  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const { devices, locationsCount } = await loadTeamDevicesAndLocations(team.id);
  const serials = devices.map((d) => d.serial);

  let range: { since?: Date; until?: Date } | undefined;
  if (period === '30d') {
    range = { since: new Date(now.getTime() - 30 * 86_400_000), until: now };
  } else if (period === '90d') {
    range = { since: new Date(now.getTime() - 90 * 86_400_000), until: now };
  } else if (period === 'year') {
    range = {
      since: new Date(Date.UTC(currentYear, 0, 1)),
      until: new Date(Date.UTC(currentYear + 1, 0, 1) - 1),
    };
  }

  const useRollups = period === 'year' || period === 'all';
  const activity = await loadPlatformActivity(
    team.id,
    devices.length,
    locationsCount,
    range,
    !useRollups,
  );

  let payload: TeamStatsPayload;
  if (useRollups) {
    const allRollups = await refreshTeamMonthlyRollups(
      team.id,
      devices,
      timezone,
      period === 'year' ? currentYear : undefined,
    );
    const filteredRollups = period === 'year'
      ? allRollups.filter((r) => r.year === currentYear)
      : allRollups;
    const merged = mergeMonthlyRollups(filteredRollups, devices);

    payload = {
      teamId: team.id,
      teamName: team.name ?? 'Team',
      period,
      timezone,
      generatedAt: now.toISOString(),
      coverage: {
        from: merged.from,
        to: merged.to,
        monthsCovered: merged.monthsCovered,
        hasRollups: filteredRollups.length > 0,
      },
      totalDataPoints: merged.totalDataPoints,
      activeDays: merged.activeDays,
      avgPerDay: merged.avgPerDay,
      busiestDay: merged.busiestDay,
      metrics: merged.metrics,
      topDevice: merged.topDevice,
      longestRunningDevice: merged.longestRunningDevice,
      devices: merged.devices,
      monthlyCounts: merged.monthlyCounts,
      activity: { ...activity, creditsSpent: merged.creditsSpent },
    };
  } else {
    const agg = await aggregateDataPointsRange(serials, devices, timezone, range);
    const syntheticRollup: TeamMonthlyRollup = {
      teamId: team.id,
      year: currentYear,
      month: now.getUTCMonth() + 1,
      timezone,
      totalPoints: agg.totalPoints,
      activeDays: agg.activeDays,
      busiestDay: agg.busiestDay,
      temperature: agg.temperature,
      humidity: agg.humidity,
      airPressure: agg.airPressure,
      devices: agg.devices,
      firstAt: agg.firstAt,
      lastAt: agg.lastAt,
      updatedAt: now,
    };
    const merged = mergeMonthlyRollups(agg.totalPoints > 0 ? [syntheticRollup] : [], devices);
    payload = {
      teamId: team.id,
      teamName: team.name ?? 'Team',
      period,
      timezone,
      generatedAt: now.toISOString(),
      coverage: {
        from: merged.from,
        to: merged.to,
        monthsCovered: agg.monthlyCounts.map((m) => m.month),
        hasRollups: false,
      },
      totalDataPoints: merged.totalDataPoints,
      activeDays: merged.activeDays,
      avgPerDay: merged.avgPerDay,
      busiestDay: merged.busiestDay,
      metrics: merged.metrics,
      topDevice: merged.topDevice,
      longestRunningDevice: merged.longestRunningDevice,
      devices: merged.devices,
      monthlyCounts: agg.monthlyCounts,
      activity,
    };
  }

  await cacheSet(TEAM_STATS_CACHE, key, payload, TEAM_STATS_CACHE_TTL_SECONDS);
  return payload;
}

export async function getTeamYearInReview(
  team: Team,
  year: number,
  rawTimezone?: string,
): Promise<TeamYearInReviewPayload> {
  const timezone = normalizeTimezone(rawTimezone);
  const key = teamYearInReviewCacheKey(team.id, year, timezone);
  const cached = await cacheGet<TeamYearInReviewPayload>(TEAM_STATS_CACHE, key);
  if (cached) return cached;

  const now = new Date();
  const { devices, locationsCount } = await loadTeamDevicesAndLocations(team.id);
  const [allRollups, activity] = await Promise.all([
    refreshTeamMonthlyRollups(team.id, devices, timezone, year),
    loadPlatformActivity(
      team.id,
      devices.length,
      locationsCount,
      {
        since: new Date(Date.UTC(year, 0, 1)),
        until: new Date(Date.UTC(year + 1, 0, 1) - 1),
      },
      false,
    ),
  ]);
  const yearRollups = allRollups.filter((r) => r.year === year);
  const availableYears = [...new Set([now.getUTCFullYear(), ...allRollups.map((r) => r.year)])].sort((a, b) => b - a);
  const merged = mergeMonthlyRollups(yearRollups, devices);

  const payload: TeamYearInReviewPayload = {
    teamId: team.id,
    teamName: team.name ?? 'Team',
    year,
    timezone,
    generatedAt: now.toISOString(),
    availableYears,
    coverage: {
      from: merged.from,
      to: merged.to,
      monthsCovered: merged.monthsCovered,
      monthsActive: merged.monthsCovered.length,
    },
    totalDataPoints: merged.totalDataPoints,
    activeDays: merged.activeDays,
    avgPerDay: merged.avgPerDay,
    busiestDay: merged.busiestDay,
    metrics: merged.metrics,
    warmestMonth: merged.warmestMonth,
    coolestMonth: merged.coolestMonth,
    topDevice: merged.topDevice,
    topLocation: merged.topLocation,
    monthlyCounts: merged.monthlyCounts,
    activity: { ...activity, creditsSpent: merged.creditsSpent },
  };

  await cacheSet(TEAM_STATS_CACHE, key, payload, TEAM_STATS_CACHE_TTL_SECONDS);
  return payload;
}
