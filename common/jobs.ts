import {
  isJsonObject,
  optionalNumber,
  optionalString,
  requiredString,
  ValidationError,
} from './validation';

export const JOB_ENVELOPE_VERSION = 1 as const;

export const JOB_QUEUES = {
  queries: 'jobs:queries',
  alerts: 'jobs:alerts',
  automations: 'jobs:automations',
  notifications: 'jobs:notifications',
} as const;

export type JobQueueKey = keyof typeof JOB_QUEUES;
export type JobQueueName = (typeof JOB_QUEUES)[JobQueueKey];

export const ALL_JOB_QUEUES: readonly JobQueueName[] = [
  JOB_QUEUES.queries,
  JOB_QUEUES.alerts,
  JOB_QUEUES.automations,
  JOB_QUEUES.notifications,
];

export type QueryJobPayload = {
  kind: 'device.query';
  queryId: string;
  userUuid: string;
  teamId?: string;
  deviceSerial?: string;
  sql: string;
  priority?: 'standard' | 'boost';
};

export type AlertJobPayload = {
  kind: 'alert.evaluate';
  scope: 'connectivity' | 'threshold';
  deviceSerial?: string;
  alertRuleId?: string;
  triggeredAt: string;
};

export type AutomationJobPayload = {
  kind: 'automation.run' | 'report.run';
  automationId: string;
  teamId?: string;
  userUuid?: string;
  scheduledFor: string;
};

export type NotificationJobPayload = {
  kind: 'notification.email' | 'notification.push' | 'notification.webhook' | 'notification.sms';
  recipient: string;
  subject?: string;
  templateId?: string;
  data: Record<string, unknown>;
};

export type JobPayloadMap = {
  [JOB_QUEUES.queries]: QueryJobPayload;
  [JOB_QUEUES.alerts]: AlertJobPayload;
  [JOB_QUEUES.automations]: AutomationJobPayload;
  [JOB_QUEUES.notifications]: NotificationJobPayload;
};

export type JobPayloadFor<Q extends JobQueueName> = JobPayloadMap[Q];

export type JobEnvelope<Q extends JobQueueName = JobQueueName> = {
  version: typeof JOB_ENVELOPE_VERSION;
  id: string;
  queue: Q;
  createdAt: string;
  attempt: number;
  maxAttempts: number;
  idempotencyKey?: string;
  priority: number;
  payload: JobPayloadFor<Q>;
};

export type DlqEntry<Q extends JobQueueName = JobQueueName> = {
  job: JobEnvelope<Q>;
  failedAt: string;
  lastError: string;
};

export function isJobQueueName(value: unknown): value is JobQueueName {
  return typeof value === 'string' && (ALL_JOB_QUEUES as readonly string[]).includes(value);
}

function validateQueryPayload(value: Record<string, unknown>): QueryJobPayload {
  const kind = requiredString(value, 'kind');
  if (kind !== 'device.query') {
    throw new ValidationError(`invalid query job kind: ${kind}`);
  }
  const priority = optionalString(value, 'priority');
  if (priority !== undefined && priority !== 'standard' && priority !== 'boost') {
    throw new ValidationError(`invalid query job priority: ${priority}`);
  }
  return {
    kind: 'device.query',
    queryId: requiredString(value, 'queryId', { maxLength: 128 }),
    userUuid: requiredString(value, 'userUuid', { maxLength: 128 }),
    teamId: optionalString(value, 'teamId', { maxLength: 128 }),
    deviceSerial: optionalString(value, 'deviceSerial', { maxLength: 128 }),
    sql: requiredString(value, 'sql', { maxLength: 64_000, trim: false }),
    priority,
  };
}

function validateAlertPayload(value: Record<string, unknown>): AlertJobPayload {
  const kind = requiredString(value, 'kind');
  if (kind !== 'alert.evaluate') {
    throw new ValidationError(`invalid alert job kind: ${kind}`);
  }
  const scope = requiredString(value, 'scope');
  if (scope !== 'connectivity' && scope !== 'threshold') {
    throw new ValidationError(`invalid alert job scope: ${scope}`);
  }
  return {
    kind: 'alert.evaluate',
    scope,
    deviceSerial: optionalString(value, 'deviceSerial', { maxLength: 128 }),
    alertRuleId: optionalString(value, 'alertRuleId', { maxLength: 128 }),
    triggeredAt: requiredString(value, 'triggeredAt', { maxLength: 64 }),
  };
}

function validateAutomationPayload(value: Record<string, unknown>): AutomationJobPayload {
  const kind = requiredString(value, 'kind');
  if (kind !== 'automation.run' && kind !== 'report.run') {
    throw new ValidationError(`invalid automation job kind: ${kind}`);
  }
  return {
    kind,
    automationId: requiredString(value, 'automationId', { maxLength: 128 }),
    teamId: optionalString(value, 'teamId', { maxLength: 128 }),
    userUuid: optionalString(value, 'userUuid', { maxLength: 128 }),
    scheduledFor: requiredString(value, 'scheduledFor', { maxLength: 64 }),
  };
}

function validateNotificationPayload(value: Record<string, unknown>): NotificationJobPayload {
  const kind = requiredString(value, 'kind');
  if (
    kind !== 'notification.email' &&
    kind !== 'notification.push' &&
    kind !== 'notification.webhook' &&
    kind !== 'notification.sms'
  ) {
    throw new ValidationError(`invalid notification job kind: ${kind}`);
  }
  const data = value['data'];
  if (!isJsonObject(data)) {
    throw new ValidationError('notification job data must be an object');
  }
  return {
    kind,
    recipient: requiredString(value, 'recipient', { maxLength: 512 }),
    subject: optionalString(value, 'subject', { maxLength: 512 }),
    templateId: optionalString(value, 'templateId', { maxLength: 128 }),
    data,
  };
}

function validatePayloadForQueue<Q extends JobQueueName>(
  queue: Q,
  raw: unknown,
): JobPayloadFor<Q> {
  if (!isJsonObject(raw)) {
    throw new ValidationError('job payload must be an object');
  }
  switch (queue) {
    case JOB_QUEUES.queries:
      return validateQueryPayload(raw) as JobPayloadFor<Q>;
    case JOB_QUEUES.alerts:
      return validateAlertPayload(raw) as JobPayloadFor<Q>;
    case JOB_QUEUES.automations:
      return validateAutomationPayload(raw) as JobPayloadFor<Q>;
    case JOB_QUEUES.notifications:
      return validateNotificationPayload(raw) as JobPayloadFor<Q>;
  }
}

export function validateJobEnvelope(raw: unknown): JobEnvelope {
  if (!isJsonObject(raw)) {
    throw new ValidationError('job envelope must be an object');
  }
  const version = optionalNumber(raw, 'version');
  if (version !== JOB_ENVELOPE_VERSION) {
    throw new ValidationError(`unsupported job envelope version: ${String(version)}`);
  }
  const queue = requiredString(raw, 'queue');
  if (!isJobQueueName(queue)) {
    throw new ValidationError(`unknown job queue: ${queue}`);
  }
  const attempt = optionalNumber(raw, 'attempt');
  if (attempt === undefined || !Number.isInteger(attempt) || attempt < 0) {
    throw new ValidationError('attempt must be a non-negative integer');
  }
  const maxAttempts = optionalNumber(raw, 'maxAttempts');
  if (maxAttempts === undefined || !Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new ValidationError('maxAttempts must be a positive integer');
  }
  const priority = optionalNumber(raw, 'priority') ?? 0;
  const payload = validatePayloadForQueue(queue, raw['payload']);

  return {
    version: JOB_ENVELOPE_VERSION,
    id: requiredString(raw, 'id', { maxLength: 128 }),
    queue,
    createdAt: requiredString(raw, 'createdAt', { maxLength: 64 }),
    attempt,
    maxAttempts,
    idempotencyKey: optionalString(raw, 'idempotencyKey', { maxLength: 256 }),
    priority,
    payload,
  };
}

export function parseJobEnvelope(serialized: string): JobEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new ValidationError('job envelope is not valid JSON');
  }
  return validateJobEnvelope(parsed);
}
