import { randomUUID } from 'node:crypto';
import {
  ASSISTANT_AUTOMATIONS_COLLECTION,
  getCollection,
  trackMongoOperation,
  type AssistantAutomationDocument,
} from '../../lib/db/internal';
import {
  ASSISTANT_AUTOMATION_DELIVERIES,
  ASSISTANT_AUTOMATION_INTERVALS,
  type AssistantAutomation,
  type AssistantAutomationDelivery,
  type AssistantAutomationInterval,
  type AssistantAutomationRun,
} from '@common';

export const ASSISTANT_AUTOMATION_MAX_PER_USER = 20;
export const ASSISTANT_AUTOMATION_MAX_PROMPT_LENGTH = 2_000;
export const ASSISTANT_AUTOMATION_MAX_TITLE_LENGTH = 100;
export const ASSISTANT_AUTOMATION_LEASE_MS = 10 * 60_000;

export type CreateAssistantAutomationInput = {
  title?: string;
  prompt: string;
  intervalMinutes: AssistantAutomationInterval;
  delivery: AssistantAutomationDelivery;
};

export type UpdateAssistantAutomationInput = Partial<CreateAssistantAutomationInput> & {
  enabled?: boolean;
};

const isInterval = (value: unknown): value is AssistantAutomationInterval =>
  typeof value === 'number' &&
  ASSISTANT_AUTOMATION_INTERVALS.includes(value as AssistantAutomationInterval);

const isDelivery = (value: unknown): value is AssistantAutomationDelivery =>
  typeof value === 'string' &&
  ASSISTANT_AUTOMATION_DELIVERIES.includes(value as AssistantAutomationDelivery);

function toAutomation(document: AssistantAutomationDocument): AssistantAutomation {
  return {
    id: document.id,
    title: document.title,
    prompt: document.prompt,
    intervalMinutes: document.intervalMinutes as AssistantAutomationInterval,
    delivery: document.delivery,
    enabled: document.enabled,
    nextRunAt: document.nextRunAt.getTime(),
    ...(document.lastRunAt ? { lastRunAt: document.lastRunAt.getTime() } : {}),
    ...(document.lastRunStatus ? { lastRunStatus: document.lastRunStatus } : {}),
    ...(document.lastRunSummary ? { lastRunSummary: document.lastRunSummary } : {}),
    ...(document.lastRunError ? { lastRunError: document.lastRunError } : {}),
    runs: (document.runs ?? []).map((run): AssistantAutomationRun => ({
      id: run.id,
      startedAt: run.startedAt.getTime(),
      finishedAt: run.finishedAt.getTime(),
      status: run.status,
      ...(run.summary ? { summary: run.summary } : {}),
      ...(run.error ? { error: run.error } : {}),
    })),
    createdAt: document.createdAt.getTime(),
    updatedAt: document.updatedAt.getTime(),
  };
}

function validatedTitle(title: string | undefined, prompt: string): string {
  const value = (title?.trim().replace(/[\r\n]+/g, ' ') || prompt.trim().split('\n', 1)[0] || 'Scheduled task').slice(
    0,
    ASSISTANT_AUTOMATION_MAX_TITLE_LENGTH,
  );
  return value;
}

function validateInput(input: CreateAssistantAutomationInput): void {
  if (
    typeof input.prompt !== 'string' ||
    input.prompt.trim().length === 0 ||
    input.prompt.length > ASSISTANT_AUTOMATION_MAX_PROMPT_LENGTH
  ) {
    throw new Error('Prompt must be between 1 and 2000 characters.');
  }
  if (!isInterval(input.intervalMinutes)) throw new Error('Unsupported automation interval.');
  if (!isDelivery(input.delivery)) throw new Error('Unsupported automation delivery.');
  if (input.title !== undefined && (typeof input.title !== 'string' || input.title.length > ASSISTANT_AUTOMATION_MAX_TITLE_LENGTH)) {
    throw new Error('Title must be at most 100 characters.');
  }
}

export async function listAssistantAutomations(userUuid: string): Promise<AssistantAutomation[]> {
  const automations = await getCollection('assistantAutomations');
  trackMongoOperation('find', ASSISTANT_AUTOMATIONS_COLLECTION);
  const documents = await automations.find({ userUuid }).sort({ updatedAt: -1 }).toArray();
  return documents.map(toAutomation);
}

export async function getAssistantAutomation(
  userUuid: string,
  id: string,
): Promise<AssistantAutomation | null> {
  const automations = await getCollection('assistantAutomations');
  trackMongoOperation('findOne', ASSISTANT_AUTOMATIONS_COLLECTION);
  const document = await automations.findOne({ userUuid, id });
  return document ? toAutomation(document) : null;
}

export async function createAssistantAutomation(
  userUuid: string,
  input: CreateAssistantAutomationInput,
  now = new Date(),
): Promise<AssistantAutomation> {
  validateInput(input);
  const automations = await getCollection('assistantAutomations');
  trackMongoOperation('countDocuments', ASSISTANT_AUTOMATIONS_COLLECTION);
  const count = await automations.countDocuments({ userUuid });
  if (count >= ASSISTANT_AUTOMATION_MAX_PER_USER) throw new Error('Automation limit reached.');

  const document: AssistantAutomationDocument = {
    id: randomUUID(),
    userUuid,
    title: validatedTitle(input.title, input.prompt),
    prompt: input.prompt.trim(),
    intervalMinutes: input.intervalMinutes,
    delivery: input.delivery,
    enabled: true,
    nextRunAt: new Date(now.getTime() + input.intervalMinutes * 60_000),
    createdAt: now,
    updatedAt: now,
  };
  trackMongoOperation('insertOne', ASSISTANT_AUTOMATIONS_COLLECTION);
  await automations.insertOne(document);
  return toAutomation(document);
}

export async function updateAssistantAutomation(
  userUuid: string,
  id: string,
  input: UpdateAssistantAutomationInput,
  now = new Date(),
): Promise<AssistantAutomation | null> {
  if (!id) throw new Error('Automation id is required.');
  const automations = await getCollection('assistantAutomations');
  trackMongoOperation('findOne', ASSISTANT_AUTOMATIONS_COLLECTION);
  const existing = await automations.findOne({ userUuid, id });
  if (!existing) return null;

  const intervalMinutes = input.intervalMinutes ?? existing.intervalMinutes;
  if (!isInterval(intervalMinutes)) throw new Error('Unsupported automation interval.');
  const next: CreateAssistantAutomationInput = {
    title: input.title ?? existing.title,
    prompt: input.prompt ?? existing.prompt,
    intervalMinutes,
    delivery: input.delivery ?? existing.delivery,
  };
  validateInput(next);
  if (input.enabled !== undefined && typeof input.enabled !== 'boolean') {
    throw new Error('Enabled must be a boolean.');
  }

  const changed: Record<string, unknown> = {
    ...('title' in input ? { title: validatedTitle(input.title, next.prompt) } : {}),
    ...('prompt' in input ? { prompt: next.prompt.trim() } : {}),
    ...('intervalMinutes' in input ? { intervalMinutes: next.intervalMinutes } : {}),
    ...('delivery' in input ? { delivery: next.delivery } : {}),
    ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
    updatedAt: now,
  };
  changed.nextRunAt = new Date(now.getTime() + next.intervalMinutes * 60_000);

  trackMongoOperation('findOneAndUpdate', ASSISTANT_AUTOMATIONS_COLLECTION);
  const updated = await automations.findOneAndUpdate(
    { userUuid, id },
    { $set: changed },
    { returnDocument: 'after' },
  );
  return updated ? toAutomation(updated) : null;
}

export async function deleteAssistantAutomation(userUuid: string, id: string): Promise<boolean> {
  const automations = await getCollection('assistantAutomations');
  trackMongoOperation('deleteOne', ASSISTANT_AUTOMATIONS_COLLECTION);
  const result = await automations.deleteOne({ userUuid, id });
  return result.deletedCount === 1;
}

export type ClaimedAssistantAutomation = AssistantAutomationDocument & {
  leaseToken: string;
};

export async function claimDueAssistantAutomation(
  now = new Date(),
): Promise<ClaimedAssistantAutomation | null> {
  const automations = await getCollection('assistantAutomations');
  const leaseToken = randomUUID();
  trackMongoOperation('findOneAndUpdate', ASSISTANT_AUTOMATIONS_COLLECTION);
  const claimed = await automations.findOneAndUpdate(
    {
      enabled: true,
      nextRunAt: { $lte: now },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
    },
    {
      $set: {
        leaseToken,
        leaseUntil: new Date(now.getTime() + ASSISTANT_AUTOMATION_LEASE_MS),
        lastRunAt: now,
        lastRunStatus: 'running',
        lastRunSummary: '',
        lastRunError: '',
        updatedAt: now,
      },
    },
    { sort: { nextRunAt: 1 }, returnDocument: 'after' },
  );
  return claimed ? { ...claimed, leaseToken } as ClaimedAssistantAutomation : null;
}

export async function claimAssistantAutomationById(
  userUuid: string,
  id: string,
  now = new Date(),
): Promise<ClaimedAssistantAutomation | null> {
  const automations = await getCollection('assistantAutomations');
  const leaseToken = randomUUID();
  trackMongoOperation('findOneAndUpdate', ASSISTANT_AUTOMATIONS_COLLECTION);
  const claimed = await automations.findOneAndUpdate(
    {
      userUuid,
      id,
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
    },
    {
      $set: {
        leaseToken,
        leaseUntil: new Date(now.getTime() + ASSISTANT_AUTOMATION_LEASE_MS),
        lastRunAt: now,
        lastRunStatus: 'running',
        lastRunSummary: '',
        lastRunError: '',
        updatedAt: now,
      },
    },
    { returnDocument: 'after' },
  );
  return claimed ? { ...claimed, leaseToken } as ClaimedAssistantAutomation : null;
}

export async function finishAssistantAutomationRun(
  claimed: ClaimedAssistantAutomation,
  result: { status: 'success' | 'error'; summary?: string; error?: string },
  now = new Date(),
): Promise<void> {
  const automations = await getCollection('assistantAutomations');
  const nextRunAt = new Date(now.getTime() + claimed.intervalMinutes * 60_000);
  const filter = { id: claimed.id, userUuid: claimed.userUuid, leaseToken: claimed.leaseToken };
  const run = {
    id: claimed.leaseToken,
    startedAt: claimed.lastRunAt ?? now,
    finishedAt: now,
    status: result.status,
    ...(result.summary ? { summary: result.summary.slice(0, 1_000) } : {}),
    ...(result.error ? { error: result.error.slice(0, 500) } : {}),
  };
  const set = {
    lastRunStatus: result.status,
    ...(result.summary ? { lastRunSummary: result.summary.slice(0, 1_000) } : {}),
    ...(result.error ? { lastRunError: result.error.slice(0, 500) } : {}),
    updatedAt: now,
  };
  trackMongoOperation('updateOne', ASSISTANT_AUTOMATIONS_COLLECTION);
  const completed = await automations.updateOne(
    { ...filter, updatedAt: claimed.updatedAt },
    {
      $set: { ...set, nextRunAt },
      $push: { runs: { $each: [run], $slice: -10 } },
      $unset: { leaseUntil: '', leaseToken: '' },
    },
  );
  if (completed.modifiedCount > 0) return;
  await automations.updateOne(
    filter,
    {
      $set: set,
      $push: { runs: { $each: [run], $slice: -10 } },
      $unset: { leaseUntil: '', leaseToken: '' },
    },
  );
}

export async function deleteAllAssistantAutomationsForUser(userUuid: string): Promise<void> {
  const automations = await getCollection('assistantAutomations');
  trackMongoOperation('deleteMany', ASSISTANT_AUTOMATIONS_COLLECTION);
  await automations.deleteMany({ userUuid });
}
