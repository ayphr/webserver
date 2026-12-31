import {
  JOB_QUEUES,
  type AlertJobPayload,
  type AutomationJobPayload,
  type NotificationJobPayload,
  type QueryJobPayload,
} from '@common';
import { setupMetricsServer } from './api/server';
import {
  assertValidEnvironment,
  REDIS_URL,
  WORKER_CONCURRENCY,
  WORKER_METRICS_PORT,
  WORKER_POLL_INTERVAL_MS,
} from './env';
import { evaluateConnectivityAlerts } from './lib/alerts';
import { runDueAssistantAutomations } from './lib/assistantAutomationRunner';
import { disconnect } from './lib/db';
import { createLogger } from './lib/logger';
import { dispatchNotificationJob } from './lib/notificationDispatch';
import { publishQueryCompletionEvent } from './lib/realtimeBridge';
import { closeRedis, getRedis, waitForRedisReady } from './lib/redis';
import { runDueAutomatedReports } from './lib/reports/reportRunner';
import { createWorkerRunner } from './lib/workerRunner';

const log = createLogger('worker');

const envValidation = assertValidEnvironment();
for (const warning of envValidation.warnings) {
  log.warn({}, warning);
}

if (!REDIS_URL) {
  log.error({}, 'REDIS_URL is required for worker process');
  process.exit(1);
}

if (!getRedis()) {
  log.warn({}, 'redis unavailable at startup; worker will retry on poll');
}

const metricsServer = setupMetricsServer(WORKER_METRICS_PORT, () => {
  log.info({ port: WORKER_METRICS_PORT }, 'worker metrics server listening');
});

const runner = createWorkerRunner({
  queues: [
    JOB_QUEUES.queries,
    JOB_QUEUES.alerts,
    JOB_QUEUES.automations,
    JOB_QUEUES.notifications,
  ],
  concurrency: WORKER_CONCURRENCY,
  pollIntervalMs: WORKER_POLL_INTERVAL_MS,
  handlers: {
    [JOB_QUEUES.queries]: async (job) => {
      const payload = job.payload as QueryJobPayload;
      try {
        // Query execution hook publishes completion events over Redis pub/sub
        // so any API server instance can fan updates out to WebSocket clients.
        log.info({ jobId: job.id, queryId: payload.queryId, priority: payload.priority }, 'device query job claimed');
        await publishQueryCompletionEvent({
          queryId: payload.queryId,
          userUuid: payload.userUuid,
          status: 'ok',
          completedAt: new Date().toISOString(),
        });
      } catch (error) {
        await publishQueryCompletionEvent({
          queryId: payload.queryId,
          userUuid: payload.userUuid,
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
          completedAt: new Date().toISOString(),
        });
        throw error;
      }
    },
    [JOB_QUEUES.alerts]: async (job) => {
      const payload = job.payload as AlertJobPayload;
      if (payload.scope === 'connectivity') {
        await evaluateConnectivityAlerts(new Date(payload.triggeredAt));
        return;
      }
      log.warn({ jobId: job.id, scope: payload.scope }, 'unsupported alert job scope');
    },
    [JOB_QUEUES.automations]: async (job) => {
      const payload = job.payload as AutomationJobPayload;
      if (payload.kind === 'automation.run') {
        await runDueAssistantAutomations();
        return;
      }
      if (payload.kind === 'report.run') {
        await runDueAutomatedReports();
        return;
      }
      log.warn({ jobId: job.id, kind: payload.kind }, 'unsupported automation job kind');
    },
    [JOB_QUEUES.notifications]: async (job) => {
      const payload = job.payload as NotificationJobPayload;
      await dispatchNotificationJob(payload);
    },
  },
});

let shuttingDown = false;

void waitForRedisReady(5_000).then((ready) => {
  if (shuttingDown) return;
  if (!ready) {
    log.warn({}, 'redis still not ready after startup wait; starting worker polling anyway');
  }
  runner.start();
});

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;

  log.info({ signal }, 'worker shutting down');

  await runner.stop();
  await metricsServer.stop();
  await closeRedis();
  await disconnect();

  process.exit(0);
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
