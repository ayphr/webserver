import { describe, expect, test } from 'bun:test';
import {
  claimSmsQuotaInCollection,
  getCurrentSmsPeriod,
  refundSmsQuotaInCollection,
  type SmsUsageCollection,
} from './smsUsage';

function createMemoryUsageCollection(): SmsUsageCollection {
  const store = new Map<string, { teamId: string; periodKey: string; used: number }>();
  const keyFor = (filter: Record<string, unknown>) => `${String(filter.teamId)}:${String(filter.periodKey)}`;

  return {
    async updateOne(filter, update, options) {
      const key = keyFor(filter);
      const existing = store.get(key);
      if (options?.upsert && !existing) {
        const setOnInsert = (update.$setOnInsert ?? {}) as { teamId: string; periodKey: string; used: number };
        store.set(key, { teamId: setOnInsert.teamId, periodKey: setOnInsert.periodKey, used: setOnInsert.used });
        return;
      }
      if (!existing) return;
      const usedFilter = filter.used as { $gte?: number } | undefined;
      if (usedFilter?.$gte !== undefined && existing.used < usedFilter.$gte) return;
      const inc = (update.$inc ?? {}) as { used?: number };
      existing.used += inc.used ?? 0;
    },
    async findOne(filter) {
      const doc = store.get(keyFor(filter));
      return doc ? { used: doc.used } : null;
    },
    async findOneAndUpdate(filter, update) {
      const doc = store.get(keyFor(filter));
      if (!doc) return null;
      const usedFilter = filter.used as { $lte?: number } | undefined;
      if (usedFilter?.$lte !== undefined && doc.used > usedFilter.$lte) return null;
      const inc = (update.$inc ?? {}) as { used?: number };
      doc.used += inc.used ?? 0;
      return { used: doc.used };
    },
  };
}

describe('smsUsage', () => {
  test('computes calendar month UTC period boundaries', () => {
    const period = getCurrentSmsPeriod(new Date('2026-12-27T01:00:00Z'));
    expect(period.periodKey).toBe('2026-12');
    expect(period.periodStart.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(period.periodEnd.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  test('enforces limit atomically and refunds on failure', async () => {
    const collection = createMemoryUsageCollection();
    const now = new Date('2026-12-27T01:00:00Z');

    const first = await claimSmsQuotaInCollection(collection, 'team-1', 2, 1, now);
    expect(first).toEqual({ ok: true, used: 1, limit: 2, periodKey: '2026-12' });

    const second = await claimSmsQuotaInCollection(collection, 'team-1', 2, 1, now);
    expect(second).toEqual({ ok: true, used: 2, limit: 2, periodKey: '2026-12' });

    const third = await claimSmsQuotaInCollection(collection, 'team-1', 2, 1, now);
    expect(third).toEqual({ ok: false, used: 2, limit: 2, periodKey: '2026-12' });

    await refundSmsQuotaInCollection(collection, 'team-1', 1, '2026-12', now);
    const retry = await claimSmsQuotaInCollection(collection, 'team-1', 2, 1, now);
    expect(retry).toEqual({ ok: true, used: 2, limit: 2, periodKey: '2026-12' });
  });

  test('rejects when limit is 0', async () => {
    const collection = createMemoryUsageCollection();
    const result = await claimSmsQuotaInCollection(collection, 'team-free', 0, 1);
    expect(result.ok).toBe(false);
    expect(result.used).toBe(0);
  });
});
