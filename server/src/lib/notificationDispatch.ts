import {
  JOB_QUEUES,
  type NotificationJobPayload,
} from '@common';
import { WORKER_QUEUES_ENABLED } from '../env';
import { sendEmail } from './email';
import { jobQueue } from './jobQueue';
import { createLogger } from './logger';
import { sendWebPushToUser } from './notifications';
import type { CreateNotificationInput } from './db/notifications';

const log = createLogger('notification-dispatch');

export async function dispatchNotificationJob(payload: NotificationJobPayload): Promise<void> {
  switch (payload.kind) {
    case 'notification.email': {
      const html = typeof payload.data.html === 'string' ? payload.data.html : '';
      const text = typeof payload.data.text === 'string' ? payload.data.text : '';
      const subject = payload.subject ?? (typeof payload.data.subject === 'string' ? payload.data.subject : 'Notification');
      const result = await sendEmail({
        to: payload.recipient,
        subject,
        html,
        text,
      });
      if (!result) {
        log.warn({ recipient: payload.recipient, subject }, 'email delivery skipped or unconfigured');
      }
      return;
    }
    case 'notification.push': {
      const input = payload.data as unknown as CreateNotificationInput;
      await sendWebPushToUser(input);
      return;
    }
    case 'notification.webhook': {
      const response = await fetch(payload.recipient, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload.data),
      });
      if (!response.ok) {
        throw new Error(`webhook responded with HTTP ${response.status}`);
      }
      return;
    }
    case 'notification.sms': {
      log.warn({ recipient: payload.recipient }, 'SMS job dispatch not yet migrated to worker');
      return;
    }
  }
}

export async function enqueueOrDispatchNotification(
  payload: NotificationJobPayload,
  options: { idempotencyKey?: string; priority?: number } = {},
): Promise<void> {
  if (!WORKER_QUEUES_ENABLED) {
    await dispatchNotificationJob(payload);
    return;
  }

  try {
    await jobQueue.enqueue(JOB_QUEUES.notifications, payload, {
      idempotencyKey: options.idempotencyKey,
      priority: options.priority,
    });
  } catch (error) {
    log.warn({ error, kind: payload.kind }, 'failed to enqueue notification job; falling back to inline dispatch');
    await dispatchNotificationJob(payload);
  }
}
