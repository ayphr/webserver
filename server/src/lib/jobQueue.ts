import { randomUUID } from 'node:crypto';
import {
  JOB_ENVELOPE_VERSION,
  parseJobEnvelope,
  type DlqEntry,
  type JobEnvelope,
  type JobPayloadFor,
  type JobQueueName,
} from '@common';
import { getRedis } from './redis';
import {
  jobDurationSeconds,
  jobEnqueuedTotal,
  jobInFlight,
  jobProcessedTotal,
  jobQueueDepth,
  jobQueueDlqDepth,
} from './metrics';

export const DEFAULT_MAX_ATTEMPTS = 5;
export const DEFAULT_LEASE_MS = 30_000;
export const DEFAULT_BACKOFF_BASE_MS = 1_000;
export const DEFAULT_BACKOFF_MAX_MS = 5 * 60 * 1_000;
export const DEFAULT_IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;

export interface QueueRedisClient {
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
  set(key: string, value: string, ...args: (string | number)[]): Promise<unknown>;
  get(key: string): Promise<string | null>;
  hset(key: string, field: string, value: string): Promise<unknown>;
  hget(key: string, field: string): Promise<string | null>;
  hdel(key: string, ...fields: string[]): Promise<number>;
  zadd(key: string, score: number | string, member: string): Promise<unknown>;
  zrem(key: string, ...members: string[]): Promise<number>;
  zcard(key: string): Promise<number>;
  rpush(key: string, ...values: string[]): Promise<number>;
  llen(key: string): Promise<number>;
}

export type EnqueueOptions = {
  id?: string;
  maxAttempts?: number;
  delayMs?: number;
  priority?: number;
  idempotencyKey?: string;
  idempotencyTtlSeconds?: number;
  nowMs?: number;
};

export type EnqueueResult = {
  id: string;
  deduplicated: boolean;
};

export type ClaimOptions = {
  leaseMs?: number;
  nowMs?: number;
};

export type FailOptions = {
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitter?: boolean;
  nowMs?: number;
};

export type FailResult =
  | { status: 'retry'; attempt: number; nextRunAtMs: number; delayMs: number }
  | { status: 'dlq'; attempt: number };

const CLAIM_LUA = `
local pendingKey = KEYS[1]
local processingKey = KEYS[2]
local dataKey = KEYS[3]
local nowMs = tonumber(ARGV[1])
local leaseExpiresAtMs = tonumber(ARGV[2])

local items = redis.call('ZRANGEBYSCORE', pendingKey, '-inf', nowMs, 'LIMIT', 0, 1)
if #items == 0 then
  return nil
end

local jobId = items[1]
redis.call('ZREM', pendingKey, jobId)
redis.call('ZADD', processingKey, leaseExpiresAtMs, jobId)
return redis.call('HGET', dataKey, jobId)
`;

const RECLAIM_STALE_LUA = `
local pendingKey = KEYS[1]
local processingKey = KEYS[2]
local nowMs = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])

local items = redis.call('ZRANGEBYSCORE', processingKey, '-inf', nowMs, 'LIMIT', 0, limit)
local reclaimed = 0
for _, jobId in ipairs(items) do
  redis.call('ZREM', processingKey, jobId)
  redis.call('ZADD', pendingKey, nowMs, jobId)
  reclaimed = reclaimed + 1
end
return reclaimed
`;

function queueKeys(queue: JobQueueName) {
  return {
    pending: `${queue}:pending`,
    processing: `${queue}:processing`,
    data: `${queue}:data`,
    dlq: `${queue}:dlq`,
    dedupe: (key: string) => `${queue}:dedupe:${key}`,
  };
}

export function computeBackoffMs(
  attempt: number,
  options: { baseDelayMs?: number; maxDelayMs?: number; jitter?: boolean } = {},
): number {
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BACKOFF_BASE_MS;
  const maxDelayMs = options.maxDelayMs ?? DEFAULT_BACKOFF_MAX_MS;
  const exponent = Math.max(0, attempt - 1);
  const rawDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** exponent);
  if (!options.jitter) return rawDelay;
  // Equal jitter keeps retries spread out while guaranteeing >= 50% of rawDelay.
  const half = Math.floor(rawDelay / 2);
  return half + Math.floor(Math.random() * (rawDelay - half + 1));
}

function getClient(override?: QueueRedisClient): QueueRedisClient {
  const redis = override ?? (getRedis() as unknown as QueueRedisClient | null);
  if (!redis) throw new Error('redis unavailable');
  return redis;
}

export function createJobQueue(redisOverride?: QueueRedisClient) {
  async function enqueue<Q extends JobQueueName>(
    queue: Q,
    payload: JobPayloadFor<Q>,
    options: EnqueueOptions = {},
  ): Promise<EnqueueResult> {
    const keys = queueKeys(queue);
    const nowMs = options.nowMs ?? Date.now();
    const jobId = options.id ?? randomUUID();

    try {
      const redis = getClient(redisOverride);

      if (options.idempotencyKey) {
        const dedupeKey = keys.dedupe(options.idempotencyKey);
        const ttl = options.idempotencyTtlSeconds ?? DEFAULT_IDEMPOTENCY_TTL_SECONDS;
        const setResult = await redis.set(dedupeKey, jobId, 'EX', ttl, 'NX');
        if (setResult !== 'OK') {
          const existingId = (await redis.get(dedupeKey)) ?? jobId;
          jobEnqueuedTotal.inc({ queue, result: 'deduplicated' });
          return { id: existingId, deduplicated: true };
        }
      }

      const envelope: JobEnvelope<Q> = {
        version: JOB_ENVELOPE_VERSION,
        id: jobId,
        queue,
        createdAt: new Date(nowMs).toISOString(),
        attempt: 0,
        maxAttempts: options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
        idempotencyKey: options.idempotencyKey,
        priority: options.priority ?? 0,
        payload,
      };

      const runAtMs = nowMs + Math.max(0, options.delayMs ?? 0);
      await redis.hset(keys.data, jobId, JSON.stringify(envelope));
      await redis.zadd(keys.pending, runAtMs, jobId);

      jobEnqueuedTotal.inc({ queue, result: 'enqueued' });
      return { id: jobId, deduplicated: false };
    } catch (error) {
      jobEnqueuedTotal.inc({ queue, result: 'error' });
      throw error;
    }
  }

  async function claim<Q extends JobQueueName>(
    queue: Q,
    options: ClaimOptions = {},
  ): Promise<JobEnvelope<Q> | null> {
    const redis = getClient(redisOverride);
    const keys = queueKeys(queue);
    const nowMs = options.nowMs ?? Date.now();
    const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;

    const raw = await redis.eval(
      CLAIM_LUA,
      3,
      keys.pending,
      keys.processing,
      keys.data,
      String(nowMs),
      String(nowMs + leaseMs),
    );

    if (typeof raw !== 'string') return null;

    const envelope = parseJobEnvelope(raw) as JobEnvelope<Q>;
    jobInFlight.inc({ queue });
    return envelope;
  }

  async function ack(
    queue: JobQueueName,
    jobId: string,
    durationSeconds?: number,
  ): Promise<void> {
    const redis = getClient(redisOverride);
    const keys = queueKeys(queue);

    await redis.zrem(keys.processing, jobId);
    await redis.hdel(keys.data, jobId);

    jobInFlight.dec({ queue });
    jobProcessedTotal.inc({ queue, result: 'success' });
    if (durationSeconds !== undefined && Number.isFinite(durationSeconds) && durationSeconds >= 0) {
      jobDurationSeconds.observe({ queue, result: 'success' }, durationSeconds);
    }
  }

  async function fail<Q extends JobQueueName>(
    queue: Q,
    job: JobEnvelope<Q>,
    error: unknown,
    options: FailOptions = {},
    durationSeconds?: number,
  ): Promise<FailResult> {
    const redis = getClient(redisOverride);
    const keys = queueKeys(queue);
    const nowMs = options.nowMs ?? Date.now();
    const nextAttempt = job.attempt + 1;
    const errorMessage = error instanceof Error ? error.message : String(error);

    await redis.zrem(keys.processing, job.id);
    jobInFlight.dec({ queue });

    if (nextAttempt >= job.maxAttempts) {
      const dlqEntry: DlqEntry<Q> = {
        job: { ...job, attempt: nextAttempt },
        failedAt: new Date(nowMs).toISOString(),
        lastError: errorMessage,
      };
      await redis.rpush(keys.dlq, JSON.stringify(dlqEntry));
      await redis.hdel(keys.data, job.id);

      jobProcessedTotal.inc({ queue, result: 'dlq' });
      if (durationSeconds !== undefined && Number.isFinite(durationSeconds) && durationSeconds >= 0) {
        jobDurationSeconds.observe({ queue, result: 'dlq' }, durationSeconds);
      }
      return { status: 'dlq', attempt: nextAttempt };
    }

    const delayMs = computeBackoffMs(nextAttempt, {
      baseDelayMs: options.baseDelayMs,
      maxDelayMs: options.maxDelayMs,
      jitter: options.jitter ?? true,
    });
    const nextRunAtMs = nowMs + delayMs;
    const updatedJob: JobEnvelope<Q> = {
      ...job,
      attempt: nextAttempt,
    };

    await redis.hset(keys.data, job.id, JSON.stringify(updatedJob));
    await redis.zadd(keys.pending, nextRunAtMs, job.id);

    jobProcessedTotal.inc({ queue, result: 'retry' });
    if (durationSeconds !== undefined && Number.isFinite(durationSeconds) && durationSeconds >= 0) {
      jobDurationSeconds.observe({ queue, result: 'retry' }, durationSeconds);
    }
    return { status: 'retry', attempt: nextAttempt, nextRunAtMs, delayMs };
  }

  async function reclaimStale(
    queue: JobQueueName,
    options: { nowMs?: number; limit?: number } = {},
  ): Promise<number> {
    const redis = getClient(redisOverride);
    const keys = queueKeys(queue);
    const nowMs = options.nowMs ?? Date.now();
    const limit = options.limit ?? 100;

    const reclaimed = await redis.eval(
      RECLAIM_STALE_LUA,
      2,
      keys.pending,
      keys.processing,
      String(nowMs),
      String(limit),
    );
    return typeof reclaimed === 'number' ? reclaimed : 0;
  }

  async function getDepth(queue: JobQueueName): Promise<number> {
    const redis = getClient(redisOverride);
    const keys = queueKeys(queue);
    return redis.zcard(keys.pending);
  }

  async function getDlqDepth(queue: JobQueueName): Promise<number> {
    const redis = getClient(redisOverride);
    const keys = queueKeys(queue);
    return redis.llen(keys.dlq);
  }

  async function refreshMetrics(queue: JobQueueName): Promise<{ depth: number; dlqDepth: number }> {
    const [depth, dlqDepth] = await Promise.all([getDepth(queue), getDlqDepth(queue)]);
    jobQueueDepth.set({ queue }, depth);
    jobQueueDlqDepth.set({ queue }, dlqDepth);
    return { depth, dlqDepth };
  }

  return {
    enqueue,
    claim,
    ack,
    fail,
    reclaimStale,
    getDepth,
    getDlqDepth,
    refreshMetrics,
  };
}

export const jobQueue = createJobQueue();
