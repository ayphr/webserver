import type { JobEnvelope, JobQueueName } from '@common';
import { createLogger } from './logger';
import { jobQueue, type FailOptions } from './jobQueue';

export type JobHandler<Q extends JobQueueName = JobQueueName> = (
  job: JobEnvelope<Q>,
) => Promise<void>;

export type JobHandlerMap = Partial<{
  [Q in JobQueueName]: JobHandler<Q>;
}>;

export type WorkerQueueLike = Pick<
  typeof jobQueue,
  'claim' | 'ack' | 'fail' | 'reclaimStale' | 'refreshMetrics'
>;

export type WorkerRunnerOptions = {
  queues: readonly JobQueueName[];
  handlers: JobHandlerMap;
  queue?: WorkerQueueLike;
  concurrency?: number;
  pollIntervalMs?: number;
  leaseMs?: number;
  reclaimIntervalMs?: number;
  metricsIntervalMs?: number;
  failOptions?: FailOptions;
  onError?: (error: unknown, context: { queue?: JobQueueName; jobId?: string }) => void;
};

export type WorkerRunner = {
  start: () => void;
  stop: () => Promise<void>;
  /** Claims and processes at most one job across configured queues. Useful for tests. */
  processOnce: () => Promise<boolean>;
  readonly inFlight: number;
};

const log = createLogger('worker-runner');

export function createWorkerRunner(options: WorkerRunnerOptions): WorkerRunner {
  const queue = options.queue ?? jobQueue;
  const concurrency = Math.max(1, options.concurrency ?? 4);
  const pollIntervalMs = Math.max(50, options.pollIntervalMs ?? 1_000);
  const leaseMs = Math.max(1_000, options.leaseMs ?? 30_000);
  const reclaimIntervalMs = Math.max(1_000, options.reclaimIntervalMs ?? 30_000);
  const metricsIntervalMs = Math.max(1_000, options.metricsIntervalMs ?? 15_000);

  let running = false;
  let activeCount = 0;
  let queueCursor = 0;
  const timers: NodeJS.Timeout[] = [];
  const activePromises = new Set<Promise<void>>();

  async function runClaimedJob(jobQueueName: JobQueueName, job: JobEnvelope): Promise<void> {
    const handler = options.handlers[jobQueueName] as JobHandler | undefined;
    const startNs = process.hrtime.bigint();
    try {
      if (!handler) {
        throw new Error(`no handler registered for queue "${jobQueueName}"`);
      }
      await handler(job);
      const durationSeconds = Number(process.hrtime.bigint() - startNs) / 1e9;
      await queue.ack(jobQueueName, job.id, durationSeconds);
    } catch (error) {
      const durationSeconds = Number(process.hrtime.bigint() - startNs) / 1e9;
      options.onError?.(error, { queue: jobQueueName, jobId: job.id });
      try {
        const result = await queue.fail(
          jobQueueName,
          job,
          error,
          options.failOptions,
          durationSeconds,
        );
        log.warn(
          { queue: jobQueueName, jobId: job.id, status: result.status, attempt: result.attempt, error },
          result.status === 'dlq' ? 'job moved to DLQ' : 'job scheduled for retry',
        );
      } catch (failError) {
        log.error({ queue: jobQueueName, jobId: job.id, error: failError }, 'failed to record job failure');
      }
    }
  }

  async function processOnce(): Promise<boolean> {
    if (options.queues.length === 0) return false;

    for (let offset = 0; offset < options.queues.length; offset += 1) {
      const idx = (queueCursor + offset) % options.queues.length;
      const targetQueue = options.queues[idx]!;
      let claimed: JobEnvelope | null;
      try {
        claimed = await queue.claim(targetQueue, { leaseMs });
      } catch (error) {
        options.onError?.(error, { queue: targetQueue });
        log.warn({ queue: targetQueue, error }, 'failed to claim job from queue');
        continue;
      }

      if (claimed) {
        queueCursor = (idx + 1) % options.queues.length;
        await runClaimedJob(targetQueue, claimed);
        return true;
      }
    }

    return false;
  }

  function schedulePump(): void {
    if (!running) return;
    while (running && activeCount < concurrency) {
      activeCount += 1;
      const work = processOnce()
        .catch((error) => {
          options.onError?.(error, {});
          log.error({ error }, 'worker loop iteration failed');
          return false;
        })
        .then((didWork) => {
          activeCount -= 1;
          activePromises.delete(work);
          if (running && didWork) {
            setImmediate(schedulePump);
          }
        });
      activePromises.add(work);
      if (activeCount >= concurrency) break;
    }
  }

  function start(): void {
    if (running) return;
    running = true;

    const pollTimer = setInterval(schedulePump, pollIntervalMs);
    pollTimer.unref?.();
    timers.push(pollTimer);

    const reclaimTimer = setInterval(() => {
      for (const targetQueue of options.queues) {
        void queue.reclaimStale(targetQueue).then((count) => {
          if (count > 0) log.info({ queue: targetQueue, count }, 'reclaimed stale job leases');
        }).catch((error) => {
          log.warn({ queue: targetQueue, error }, 'failed to reclaim stale leases');
        });
      }
    }, reclaimIntervalMs);
    reclaimTimer.unref?.();
    timers.push(reclaimTimer);

    const metricsTimer = setInterval(() => {
      for (const targetQueue of options.queues) {
        void queue.refreshMetrics(targetQueue).catch((error) => {
          log.warn({ queue: targetQueue, error }, 'failed to refresh queue metrics');
        });
      }
    }, metricsIntervalMs);
    metricsTimer.unref?.();
    timers.push(metricsTimer);

    schedulePump();
    log.info({ queues: options.queues, concurrency, pollIntervalMs }, 'worker runner started');
  }

  async function stop(): Promise<void> {
    running = false;
    for (const timer of timers) clearInterval(timer);
    timers.length = 0;
    await Promise.allSettled([...activePromises]);
    log.info({}, 'worker runner stopped');
  }

  return {
    start,
    stop,
    processOnce,
    get inFlight() {
      return activeCount;
    },
  };
}
