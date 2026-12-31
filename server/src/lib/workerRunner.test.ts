import { describe, expect, test } from 'bun:test';
import { JOB_QUEUES, type JobEnvelope } from '@common';
import { createWorkerRunner, type WorkerQueueLike } from './workerRunner';

function createMemoryQueueHarness() {
  const pending: JobEnvelope[] = [];
  const acked: string[] = [];
  const failed: Array<{ id: string; status: 'retry' | 'dlq'; attempt: number; error: string }> = [];
  let reclaimedCount = 0;

  const queue: WorkerQueueLike = {
    async claim<Q extends JobEnvelope['queue']>(targetQueue: Q): Promise<JobEnvelope<Q> | null> {
      const idx = pending.findIndex((item) => item.queue === targetQueue);
      if (idx === -1) return null;
      return (pending.splice(idx, 1)[0] ?? null) as JobEnvelope<Q> | null;
    },
    async ack(_targetQueue, jobId) {
      acked.push(jobId);
    },
    async fail(_targetQueue, job, error) {
      const attempt = job.attempt + 1;
      const message = error instanceof Error ? error.message : String(error);
      if (attempt >= job.maxAttempts) {
        failed.push({ id: job.id, status: 'dlq', attempt, error: message });
        return { status: 'dlq', attempt };
      }
      pending.push({ ...job, attempt });
      failed.push({ id: job.id, status: 'retry', attempt, error: message });
      return { status: 'retry', attempt, nextRunAtMs: Date.now() + 100, delayMs: 100 };
    },
    async reclaimStale() {
      return reclaimedCount;
    },
    async refreshMetrics() {
      return { depth: pending.length, dlqDepth: failed.filter((f) => f.status === 'dlq').length };
    },
  };

  return {
    pending,
    acked,
    failed,
    setReclaimed: (count: number) => {
      reclaimedCount = count;
    },
    queue,
  };
}

describe('workerRunner', () => {
  test('processes and acknowledges alert jobs', async () => {
    const harness = createMemoryQueueHarness();
    const seen: string[] = [];
    harness.pending.push({
      version: 1,
      id: 'alert-1',
      queue: JOB_QUEUES.alerts,
      createdAt: '2026-12-31T00:00:00.000Z',
      attempt: 0,
      maxAttempts: 3,
      priority: 0,
      payload: {
        kind: 'alert.evaluate',
        scope: 'connectivity',
        triggeredAt: '2026-12-31T00:00:00.000Z',
      },
    });

    const runner = createWorkerRunner({
      queues: [JOB_QUEUES.alerts, JOB_QUEUES.notifications],
      queue: harness.queue,
      handlers: {
        [JOB_QUEUES.alerts]: async (job) => {
          seen.push(job.id);
        },
      },
    });

    const didWork = await runner.processOnce();
    expect(didWork).toBe(true);
    expect(seen).toEqual(['alert-1']);
    expect(harness.acked).toEqual(['alert-1']);
    expect(harness.failed).toEqual([]);
  });

  test('retries transient failures and succeeds on subsequent attempt', async () => {
    const harness = createMemoryQueueHarness();
    let calls = 0;

    harness.pending.push({
      version: 1,
      id: 'notif-1',
      queue: JOB_QUEUES.notifications,
      createdAt: '2026-12-31T00:00:00.000Z',
      attempt: 0,
      maxAttempts: 3,
      priority: 0,
      payload: {
        kind: 'notification.webhook',
        recipient: 'https://example.com/hook',
        data: { ok: true },
      },
    });

    const runner = createWorkerRunner({
      queues: [JOB_QUEUES.notifications],
      queue: harness.queue,
      handlers: {
        [JOB_QUEUES.notifications]: async () => {
          calls += 1;
          if (calls === 1) throw new Error('transient 503');
        },
      },
    });

    expect(await runner.processOnce()).toBe(true);
    expect(harness.failed).toEqual([
      { id: 'notif-1', status: 'retry', attempt: 1, error: 'transient 503' },
    ]);

    expect(await runner.processOnce()).toBe(true);
    expect(harness.acked).toEqual(['notif-1']);
    expect(calls).toBe(2);
  });

  test('promotes persistently failing job to DLQ when maxAttempts reached', async () => {
    const harness = createMemoryQueueHarness();
    harness.pending.push({
      version: 1,
      id: 'notif-dlq',
      queue: JOB_QUEUES.notifications,
      createdAt: '2026-12-31T00:00:00.000Z',
      attempt: 0,
      maxAttempts: 2,
      priority: 0,
      payload: {
        kind: 'notification.email',
        recipient: 'bad@example.com',
        data: { html: '<p>hi</p>' },
      },
    });

    const runner = createWorkerRunner({
      queues: [JOB_QUEUES.notifications],
      queue: harness.queue,
      handlers: {
        [JOB_QUEUES.notifications]: async () => {
          throw new Error('smtp rejected');
        },
      },
    });

    await runner.processOnce();
    await runner.processOnce();

    expect(harness.acked).toEqual([]);
    expect(harness.failed).toEqual([
      { id: 'notif-dlq', status: 'retry', attempt: 1, error: 'smtp rejected' },
      { id: 'notif-dlq', status: 'dlq', attempt: 2, error: 'smtp rejected' },
    ]);
    expect(harness.pending.length).toBe(0);
  });
});
