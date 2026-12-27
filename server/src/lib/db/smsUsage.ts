import {
  getCollection,
  trackMongoOperation,
  SMS_USAGE_COLLECTION,
} from './internal';

export type SmsPeriod = {
  periodKey: string;
  periodStart: Date;
  periodEnd: Date;
};

/** Computes the current calendar month window in UTC (`YYYY-MM`). */
export function getCurrentSmsPeriod(now: Date = new Date()): SmsPeriod {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const periodStart = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const periodEnd = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0));
  const periodKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  return { periodKey, periodStart, periodEnd };
}

export type SmsUsageCollection = {
  updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
  findOne(filter: Record<string, unknown>): Promise<{ used?: number } | null>;
  findOneAndUpdate(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<{ used?: number } | null>;
};

export type SmsQuotaClaimResult = {
  ok: boolean;
  used: number;
  limit: number;
  periodKey: string;
};

export async function claimSmsQuotaInCollection(
  collection: SmsUsageCollection,
  teamId: string,
  limit: number,
  count = 1,
  now: Date = new Date(),
): Promise<SmsQuotaClaimResult> {
  const { periodKey } = getCurrentSmsPeriod(now);
  const amount = Math.max(1, Math.floor(count));
  if (limit < amount) {
    const current = await collection.findOne({ teamId, periodKey });
    return { ok: false, used: current?.used ?? 0, limit, periodKey };
  }

  // Ensure the monthly bucket exists without overwriting an existing counter.
  await collection.updateOne(
    { teamId, periodKey },
    { $setOnInsert: { teamId, periodKey, used: 0, createdAt: now, updatedAt: now } },
    { upsert: true },
  );

  const updated = await collection.findOneAndUpdate(
    { teamId, periodKey, used: { $lte: limit - amount } },
    { $inc: { used: amount }, $set: { updatedAt: now } },
    { returnDocument: 'after' },
  );

  if (!updated) {
    const current = await collection.findOne({ teamId, periodKey });
    return { ok: false, used: current?.used ?? limit, limit, periodKey };
  }

  return { ok: true, used: updated.used ?? amount, limit, periodKey };
}

export async function refundSmsQuotaInCollection(
  collection: SmsUsageCollection,
  teamId: string,
  count = 1,
  periodKey?: string,
  now: Date = new Date(),
): Promise<void> {
  const key = periodKey ?? getCurrentSmsPeriod(now).periodKey;
  const amount = Math.max(1, Math.floor(count));
  await collection.updateOne(
    { teamId, periodKey: key, used: { $gte: amount } },
    { $inc: { used: -amount }, $set: { updatedAt: now } },
  );
}

export async function claimSmsQuota(
  teamId: string,
  limit: number,
  count = 1,
  now: Date = new Date(),
): Promise<SmsQuotaClaimResult> {
  const collection = await getCollection('smsUsage') as unknown as SmsUsageCollection;
  trackMongoOperation('findOneAndUpdate', SMS_USAGE_COLLECTION);
  return claimSmsQuotaInCollection(collection, teamId, limit, count, now);
}

export async function refundSmsQuota(
  teamId: string,
  count = 1,
  periodKey?: string,
  now: Date = new Date(),
): Promise<void> {
  const collection = await getCollection('smsUsage') as unknown as SmsUsageCollection;
  trackMongoOperation('updateOne', SMS_USAGE_COLLECTION);
  return refundSmsQuotaInCollection(collection, teamId, count, periodKey, now);
}

export async function getSmsUsage(
  teamId: string,
  now: Date = new Date(),
): Promise<{ used: number } & SmsPeriod> {
  const period = getCurrentSmsPeriod(now);
  const collection = await getCollection('smsUsage');
  trackMongoOperation('findOne', SMS_USAGE_COLLECTION);
  const doc = await collection.findOne({ teamId, periodKey: period.periodKey });
  return {
    used: doc?.used ?? 0,
    ...period,
  };
}

export async function resetSmsUsage(
  teamId: string,
  now: Date = new Date(),
): Promise<void> {
  const { periodKey } = getCurrentSmsPeriod(now);
  const collection = await getCollection('smsUsage');
  trackMongoOperation('updateOne', SMS_USAGE_COLLECTION);
  await collection.updateOne(
    { teamId, periodKey },
    { $set: { used: 0, updatedAt: now } },
  );
}
