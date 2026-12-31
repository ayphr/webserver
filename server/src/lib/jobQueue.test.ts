import { describe, expect, test } from 'bun:test';
import { JOB_QUEUES, parseJobEnvelope, type DlqEntry } from '@common';
import { computeBackoffMs, createJobQueue, type QueueRedisClient } from './jobQueue';

function createFakeRedis(): QueueRedisClient & {
  strings: Map<string, string>;
  hashes: Map<string, Map<string, string>>;
  zsets: Map<string, Map<string, number>>;
  lists: Map<string, string[]>;
} {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const zsets = new Map<string, Map<string, number>>();
  const lists = new Map<string, string[]>();

  const getHash = (key: string) => {
    let map = hashes.get(key);
    if (!map) {
      map = new Map();
      hashes.set(key, map);
    }
    return map;
  };

  const getZset = (key: string) => {
    let map = zsets.get(key);
    if (!map) {
      map = new Map();
      zsets.set(key, map);
    }
    return map;
  };

  return {
    strings,
    hashes,
    zsets,
    lists,
    async eval(script, _numKeys, ...args) {
      if (script.includes('HGET')) {
        // CLAIM_LUA
        const pendingKey = args[0]!;
        const processingKey = args[1]!;
        const dataKey = args[2]!;
        const nowMs = Number(args[3]);
        const leaseExpiresAtMs = Number(args[4]);
        const pending = getZset(pendingKey);
        const ready = [...pending.entries()]
          .filter(([, score]) => score <= nowMs)
          .sort((a, b) => a[1] - b[1]);
        const first = ready[0];
        if (!first) return null;
        const [jobId] = first;
        pending.delete(jobId);
        getZset(processingKey).set(jobId, leaseExpiresAtMs);
        return getHash(dataKey).get(jobId) ?? null;
      }

      if (script.includes('reclaimed')) {
        // RECLAIM_STALE_LUA
        const pendingKey = args[0]!;
        const processingKey = args[1]!;
        const nowMs = Number(args[2]);
        const limit = Number(args[3]);
        const processing = getZset(processingKey);
        const stale = [...processing.entries()]
          .filter(([, score]) => score <= nowMs)
          .sort((a, b) => a[1] - b[1])
          .slice(0, limit);
        const pending = getZset(pendingKey);
        for (const [jobId] of stale) {
          processing.delete(jobId);
          pending.set(jobId, nowMs);
        }
        return stale.length;
      }

      throw new Error('unsupported script in fake redis');
    },
    async set(key, value, ...args) {
      const hasNx = args.includes('NX');
      if (hasNx && strings.has(key)) return null;
      strings.set(key, value);
      return 'OK';
    },
    async get(key) {
      return strings.get(key) ?? null;
    },
    async hset(key, field, value) {
      getHash(key).set(field, value);
      return 1;
    },
    async hget(key, field) {
      return getHash(key).get(field) ?? null;
    },
    async hdel(key, ...fields) {
      const map = getHash(key);
      let deleted = 0;
      for (const field of fields) {
        if (map.delete(field)) deleted += 1;
      }
      return deleted;
    },
    async zadd(key, score, member) {
      getZset(key).set(member, Number(score));
      return 1;
    },
    async zrem(key, ...members) {
      const map = getZset(key);
      let removed = 0;
      for (const member of members) {
        if (map.delete(member)) removed += 1;
      }
      return removed;
    },
    async zcard(key) {
      return getZset(key).size;
    },
    async rpush(key, ...values) {
      const list = lists.get(key) ?? [];
      list.push(...values);
      lists.set(key, list);
      return list.length;
    },
    async llen(key) {
      return (lists.get(key) ?? []).length;
    },
  };
}

describe('computeBackoffMs', () => {
  test('doubles exponentially and caps at maxDelayMs', () => {
    expect(computeBackoffMs(1, { baseDelayMs: 1_000, maxDelayMs: 10_000, jitter: false })).toBe(1_000);
    expect(computeBackoffMs(2, { baseDelayMs: 1_000, maxDelayMs: 10_000, jitter: false })).toBe(2_000);
    expect(computeBackoffMs(3, { baseDelayMs: 1_000, maxDelayMs: 10_000, jitter: false })).toBe(4_000);
    expect(computeBackoffMs(5, { baseDelayMs: 1_000, maxDelayMs: 10_000, jitter: false })).toBe(10_000);
  });

  test('equal jitter stays between 50% and 100% of raw delay', () => {
    const delay = computeBackoffMs(3, { baseDelayMs: 1_000, maxDelayMs: 10_000, jitter: true });
    expect(delay).toBeGreaterThanOrEqual(2_000);
    expect(delay).toBeLessThanOrEqual(4_000);
  });
});

describe('jobQueue', () => {
  test('enqueue, claim, and ack round-trip', async () => {
    const redis = createFakeRedis();
    const queue = createJobQueue(redis);

    const enqueued = await queue.enqueue(
      JOB_QUEUES.notifications,
      {
        kind: 'notification.email',
        recipient: 'ops@ayphr.com',
        subject: 'Alert',
        data: { device: 'abc' },
      },
      { nowMs: 1_000 },
    );

    expect(enqueued.deduplicated).toBe(false);
    expect(await queue.getDepth(JOB_QUEUES.notifications)).toBe(1);

    const claimed = await queue.claim(JOB_QUEUES.notifications, { nowMs: 1_000 });
    expect(claimed).not.toBeNull();
    expect(claimed?.id).toBe(enqueued.id);
    expect(claimed?.payload.kind).toBe('notification.email');
    expect(await queue.getDepth(JOB_QUEUES.notifications)).toBe(0);

    await queue.ack(JOB_QUEUES.notifications, claimed!.id, 0.25);
    expect(await queue.claim(JOB_QUEUES.notifications, { nowMs: 2_000 })).toBeNull();
  });

  test('deduplicates enqueue with the same idempotencyKey', async () => {
    const redis = createFakeRedis();
    const queue = createJobQueue(redis);

    const first = await queue.enqueue(
      JOB_QUEUES.alerts,
      { kind: 'alert.evaluate', scope: 'connectivity', triggeredAt: '2026-12-31T00:00:00.000Z' },
      { idempotencyKey: 'conn-2026-12-31-00', nowMs: 1_000 },
    );
    const second = await queue.enqueue(
      JOB_QUEUES.alerts,
      { kind: 'alert.evaluate', scope: 'connectivity', triggeredAt: '2026-12-31T00:00:00.000Z' },
      { idempotencyKey: 'conn-2026-12-31-00', nowMs: 1_100 },
    );

    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(second.id).toBe(first.id);
    expect(await queue.getDepth(JOB_QUEUES.alerts)).toBe(1);
  });

  test('retries with exponential backoff then moves to DLQ on maxAttempts', async () => {
    const redis = createFakeRedis();
    const queue = createJobQueue(redis);

    await queue.enqueue(
      JOB_QUEUES.automations,
      {
        kind: 'automation.run',
        automationId: 'auto-1',
        scheduledFor: '2026-12-31T00:00:00.000Z',
      },
      { maxAttempts: 2, nowMs: 10_000 },
    );

    const firstClaim = await queue.claim(JOB_QUEUES.automations, { nowMs: 10_000 });
    expect(firstClaim?.attempt).toBe(0);

    const fail1 = await queue.fail(
      JOB_QUEUES.automations,
      firstClaim!,
      new Error('temporary outage'),
      { baseDelayMs: 1_000, maxDelayMs: 10_000, jitter: false, nowMs: 10_500 },
    );
    expect(fail1).toEqual({
      status: 'retry',
      attempt: 1,
      nextRunAtMs: 11_500,
      delayMs: 1_000,
    });

    // Not claimable before backoff expires.
    expect(await queue.claim(JOB_QUEUES.automations, { nowMs: 11_499 })).toBeNull();

    const secondClaim = await queue.claim(JOB_QUEUES.automations, { nowMs: 11_500 });
    expect(secondClaim?.attempt).toBe(1);

    const fail2 = await queue.fail(
      JOB_QUEUES.automations,
      secondClaim!,
      new Error('permanent failure'),
      { nowMs: 12_000 },
    );
    expect(fail2).toEqual({ status: 'dlq', attempt: 2 });
    expect(await queue.getDlqDepth(JOB_QUEUES.automations)).toBe(1);

    const rawDlq = redis.lists.get(`${JOB_QUEUES.automations}:dlq`)?.[0];
    const parsed = JSON.parse(rawDlq!) as DlqEntry<typeof JOB_QUEUES.automations>;
    expect(parsed.lastError).toBe('permanent failure');
    expect(parsed.job.attempt).toBe(2);
  });

  test('reclaims stale processing leases', async () => {
    const redis = createFakeRedis();
    const queue = createJobQueue(redis);

    await queue.enqueue(
      JOB_QUEUES.queries,
      {
        kind: 'device.query',
        queryId: 'q-1',
        userUuid: 'u-1',
        sql: 'SELECT 1',
      },
      { nowMs: 1_000 },
    );

    const claimed = await queue.claim(JOB_QUEUES.queries, { nowMs: 1_000, leaseMs: 5_000 });
    expect(claimed).not.toBeNull();

    expect(await queue.reclaimStale(JOB_QUEUES.queries, { nowMs: 5_999 })).toBe(0);
    expect(await queue.reclaimStale(JOB_QUEUES.queries, { nowMs: 6_000 })).toBe(1);
    expect(await queue.getDepth(JOB_QUEUES.queries)).toBe(1);

    const reclaimed = await queue.claim(JOB_QUEUES.queries, { nowMs: 6_100 });
    expect(reclaimed?.id).toBe(claimed?.id);
  });

  test('rejects invalid job envelopes', () => {
    expect(() => parseJobEnvelope('{bad json')).toThrow();
    expect(() =>
      parseJobEnvelope(
        JSON.stringify({
          version: 99,
          id: '1',
          queue: JOB_QUEUES.alerts,
          createdAt: '2026-12-31T00:00:00.000Z',
          attempt: 0,
          maxAttempts: 3,
          payload: { kind: 'alert.evaluate', scope: 'connectivity', triggeredAt: 'now' },
        }),
      ),
    ).toThrow();
  });
});
