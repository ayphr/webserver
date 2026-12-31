import { JOB_QUEUES } from '@common';
import { WORKER_QUEUES_ENABLED } from '../env';
import { countActiveDevices, countDevices, getUserCount } from './db';
import { reverifyAllDomains } from './domainReverification';
import { jobQueue } from './jobQueue';
import {
  setActiveDevices,
  setProcessMaxFds,
  setProcessOpenFds,
  setProcessVirtualMemoryBytes,
  setTotalDevices,
  setTotalUsers,
} from './metrics';
import { runBackgroundTask, scheduleBackgroundTask } from './backgroundTasks';
import { runDueAssistantAutomations } from './assistantAutomationRunner';
import { runDueAutomatedReports } from './reports/reportRunner';
import { evaluateConnectivityAlerts } from './alerts';
import { sendTrialEndingEmails } from './teamBillingSync';
import { purgeExpiredSupportAttachments } from './support';
import { createLogger } from './logger';

const ACTIVE_DEVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
const ACTIVE_DEVICE_REFRESH_MS = 60_000;
const ENTITY_COUNT_REFRESH_MS = 60_000;
const DOMAIN_REVERIFY_REFRESH_MS = 5 * 60 * 1000;
const PROCESS_METRICS_REFRESH_MS = 60_000;
const TRIAL_ENDING_EMAIL_REFRESH_MS = 30 * 60 * 1000;
const CONNECTIVITY_ALERTS_REFRESH_MS = 60_000;
const SUPPORT_ATTACHMENT_CLEANUP_MS = 24 * 60 * 60 * 1000;
const log = createLogger('server-lifecycle');

async function refreshActiveDevices(): Promise<void> {
  const since = new Date(Date.now() - ACTIVE_DEVICE_WINDOW_MS);
  setActiveDevices(await countActiveDevices(since));
}

async function refreshEntityCounts(): Promise<void> {
  const [users, devices] = await Promise.allSettled([getUserCount(), countDevices()]);
  if (users.status === 'fulfilled') setTotalUsers(users.value);
  else log.warn({ error: users.reason }, 'failed to refresh user count');
  if (devices.status === 'fulfilled') setTotalDevices(devices.value);
  else log.warn({ error: devices.reason }, 'failed to refresh device count');
}

async function refreshProcessMetrics(): Promise<void> {
  if (process.platform !== 'linux') return;
  const fs = await import('node:fs/promises');
  const fdEntries = await fs.readdir('/proc/self/fd').catch(() => [] as string[]);
  setProcessOpenFds(fdEntries.length);

  const limits = await fs.readFile('/proc/self/limits', 'utf8').catch(() => '');
  const match = limits.match(/Max open files\s+(\d+)/);
  if (match) setProcessMaxFds(Number(match[1]));

  const statm = await fs.readFile('/proc/self/statm', 'utf8').catch(() => '');
  const pages = statm.trim().split(/\s+/);
  if (pages.length > 0) setProcessVirtualMemoryBytes(Number(pages[0]) * 4096);
}

async function dispatchConnectivityAlerts(): Promise<void> {
  if (!WORKER_QUEUES_ENABLED) {
    await evaluateConnectivityAlerts();
    return;
  }

  const now = new Date();
  const minuteBucket = now.toISOString().slice(0, 16);
  try {
    await jobQueue.enqueue(
      JOB_QUEUES.alerts,
      {
        kind: 'alert.evaluate',
        scope: 'connectivity',
        triggeredAt: now.toISOString(),
      },
      { idempotencyKey: `connectivity:${minuteBucket}` },
    );
  } catch (error) {
    log.warn({ error }, 'failed to enqueue connectivity alert job; running in-process fallback');
    await evaluateConnectivityAlerts(now);
  }
}

async function dispatchAssistantAutomations(): Promise<void> {
  if (!WORKER_QUEUES_ENABLED) {
    await runDueAssistantAutomations();
    return;
  }

  const now = new Date();
  const minuteBucket = now.toISOString().slice(0, 16);
  try {
    await jobQueue.enqueue(
      JOB_QUEUES.automations,
      {
        kind: 'automation.run',
        automationId: `tick:${minuteBucket}`,
        scheduledFor: now.toISOString(),
      },
      { idempotencyKey: `automations:${minuteBucket}` },
    );
  } catch (error) {
    log.warn({ error }, 'failed to enqueue assistant automation job; running in-process fallback');
    await runDueAssistantAutomations();
  }
}

async function dispatchAutomatedReports(): Promise<void> {
  if (!WORKER_QUEUES_ENABLED) {
    await runDueAutomatedReports();
    return;
  }

  const now = new Date();
  const minuteBucket = now.toISOString().slice(0, 16);
  try {
    await jobQueue.enqueue(
      JOB_QUEUES.automations,
      {
        kind: 'report.run',
        automationId: `reports-tick:${minuteBucket}`,
        scheduledFor: now.toISOString(),
      },
      { idempotencyKey: `reports:${minuteBucket}` },
    );
  } catch (error) {
    log.warn({ error }, 'failed to enqueue automated report job; running in-process fallback');
    await runDueAutomatedReports();
  }
}

export function startServerLifecycle(): () => void {
  void runBackgroundTask('active-device-refresh', refreshActiveDevices);
  void runBackgroundTask('entity-count-refresh', refreshEntityCounts);
  void runBackgroundTask('process-metrics-refresh', refreshProcessMetrics);
  void runBackgroundTask('domain-reverification', reverifyAllDomains);
  void runBackgroundTask('assistant-automations', dispatchAssistantAutomations);
  void runBackgroundTask('automated-reports', dispatchAutomatedReports);
  void runBackgroundTask('device-connectivity-alerts', dispatchConnectivityAlerts);
  void runBackgroundTask('trial-ending-emails', async () => {
    await sendTrialEndingEmails();
  });
  void runBackgroundTask('support-attachment-cleanup', async () => {
    await purgeExpiredSupportAttachments();
  });

  const timers = [
    scheduleBackgroundTask('active-device-refresh', ACTIVE_DEVICE_REFRESH_MS, refreshActiveDevices),
    scheduleBackgroundTask('entity-count-refresh', ENTITY_COUNT_REFRESH_MS, refreshEntityCounts),
    scheduleBackgroundTask('process-metrics-refresh', PROCESS_METRICS_REFRESH_MS, refreshProcessMetrics),
    scheduleBackgroundTask('domain-reverification', DOMAIN_REVERIFY_REFRESH_MS, reverifyAllDomains),
    scheduleBackgroundTask('assistant-automations', 60_000, dispatchAssistantAutomations),
    scheduleBackgroundTask('automated-reports', 60_000, dispatchAutomatedReports),
    scheduleBackgroundTask('device-connectivity-alerts', CONNECTIVITY_ALERTS_REFRESH_MS, dispatchConnectivityAlerts),
    scheduleBackgroundTask('trial-ending-emails', TRIAL_ENDING_EMAIL_REFRESH_MS, async () => {
      await sendTrialEndingEmails();
    }),
    scheduleBackgroundTask('support-attachment-cleanup', SUPPORT_ATTACHMENT_CLEANUP_MS, async () => {
      await purgeExpiredSupportAttachments();
    }),
  ];

  return () => {
    for (const timer of timers) clearInterval(timer);
  };
}
