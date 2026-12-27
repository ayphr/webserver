import { randomUUID } from 'node:crypto';
import {
  REPORT_FREQUENCIES,
  REPORT_SECTIONS,
  type AutomatedReport,
  type CreateAutomatedReportInput,
  type ReportFrequency,
  type ReportRunRecord,
  type ReportSchedule,
  type ReportSection,
  type UpdateAutomatedReportInput,
} from '@common';
import {
  AUTOMATED_REPORTS_COLLECTION,
  getCollection,
  trackMongoOperation,
  type AutomatedReportDocument,
} from './internal';

export const AUTOMATED_REPORT_MAX_NAME_LENGTH = 100;
export const AUTOMATED_REPORT_LEASE_MS = 10 * 60_000;
export const AUTOMATED_REPORT_MAX_RUNS_STORED = 20;

const isFrequency = (value: unknown): value is ReportFrequency =>
  typeof value === 'string' && REPORT_FREQUENCIES.includes(value as ReportFrequency);

const isSection = (value: unknown): value is ReportSection =>
  typeof value === 'string' && REPORT_SECTIONS.includes(value as ReportSection);

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function getZonedParts(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    weekday: weekdayMap[map.weekday ?? 'Sun'] ?? 0,
  };
}

/**
 * Computes the UTC timestamp corresponding to a wall-clock date/time in `timeZone`.
 */
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  // Initial guess treating wall clock as UTC, then adjust by the timezone offset at that instant.
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  const parts = getZonedParts(utcGuess, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0);
  const diffMs = asUtc - utcGuess.getTime();
  return new Date(utcGuess.getTime() - diffMs);
}

/**
 * Computes the next scheduled UTC run Date strictly after `after`.
 */
export function computeNextReportRunAt(schedule: ReportSchedule, after = new Date()): Date {
  const tz = isValidTimezone(schedule.timezone) ? schedule.timezone : 'UTC';
  const nowParts = getZonedParts(after, tz);

  if (schedule.frequency === 'daily') {
    let candidate = zonedTimeToUtc(nowParts.year, nowParts.month, nowParts.day, schedule.hour, schedule.minute, tz);
    if (candidate.getTime() <= after.getTime()) {
      const tomorrow = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + 1));
      candidate = zonedTimeToUtc(
        tomorrow.getUTCFullYear(),
        tomorrow.getUTCMonth() + 1,
        tomorrow.getUTCDate(),
        schedule.hour,
        schedule.minute,
        tz,
      );
    }
    return candidate;
  }

  if (schedule.frequency === 'weekly') {
    const targetDow = schedule.dayOfWeek ?? 1; // Monday default
    let deltaDays = (targetDow - nowParts.weekday + 7) % 7;
    let targetDate = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + deltaDays));
    let candidate = zonedTimeToUtc(
      targetDate.getUTCFullYear(),
      targetDate.getUTCMonth() + 1,
      targetDate.getUTCDate(),
      schedule.hour,
      schedule.minute,
      tz,
    );
    if (candidate.getTime() <= after.getTime()) {
      deltaDays += 7;
      targetDate = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + deltaDays));
      candidate = zonedTimeToUtc(
        targetDate.getUTCFullYear(),
        targetDate.getUTCMonth() + 1,
        targetDate.getUTCDate(),
        schedule.hour,
        schedule.minute,
        tz,
      );
    }
    return candidate;
  }

  // monthly (dayOfMonth 1-28)
  const targetDom = Math.min(28, Math.max(1, schedule.dayOfMonth ?? 1));
  let candidate = zonedTimeToUtc(nowParts.year, nowParts.month, targetDom, schedule.hour, schedule.minute, tz);
  if (candidate.getTime() <= after.getTime()) {
    const nextMonth = new Date(Date.UTC(nowParts.year, nowParts.month, 1));
    candidate = zonedTimeToUtc(
      nextMonth.getUTCFullYear(),
      nextMonth.getUTCMonth() + 1,
      targetDom,
      schedule.hour,
      schedule.minute,
      tz,
    );
  }
  return candidate;
}

export function getReportPeriodWindow(frequency: ReportFrequency, end = new Date()): { start: Date; end: Date } {
  const endMs = end.getTime();
  if (frequency === 'daily') {
    return { start: new Date(endMs - 24 * 60 * 60 * 1000), end };
  }
  if (frequency === 'weekly') {
    return { start: new Date(endMs - 7 * 24 * 60 * 60 * 1000), end };
  }
  return { start: new Date(endMs - 30 * 24 * 60 * 60 * 1000), end };
}

function normalizeSchedule(raw: ReportSchedule): ReportSchedule {
  if (!raw || typeof raw !== 'object') throw new Error('Schedule is required.');
  if (!isFrequency(raw.frequency)) throw new Error('Unsupported report frequency.');
  const hour = Math.trunc(Number(raw.hour));
  const minute = Math.trunc(Number(raw.minute));
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) throw new Error('Hour must be between 0 and 23.');
  if (!Number.isFinite(minute) || minute < 0 || minute > 59) throw new Error('Minute must be between 0 and 59.');
  const timezone = typeof raw.timezone === 'string' && raw.timezone.trim() ? raw.timezone.trim() : 'UTC';
  if (!isValidTimezone(timezone)) throw new Error(`Invalid timezone "${timezone}".`);

  const normalized: ReportSchedule = { frequency: raw.frequency, hour, minute, timezone };
  if (raw.frequency === 'weekly') {
    const dayOfWeek = Math.trunc(Number(raw.dayOfWeek ?? 1));
    if (!Number.isFinite(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      throw new Error('Day of week must be between 0 (Sun) and 6 (Sat).');
    }
    normalized.dayOfWeek = dayOfWeek;
  } else if (raw.frequency === 'monthly') {
    const dayOfMonth = Math.trunc(Number(raw.dayOfMonth ?? 1));
    if (!Number.isFinite(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 28) {
      throw new Error('Day of month must be between 1 and 28.');
    }
    normalized.dayOfMonth = dayOfMonth;
  }
  return normalized;
}

function normalizeName(name: unknown): string {
  if (typeof name !== 'string') throw new Error('Report name is required.');
  const trimmed = name.trim().replace(/[\r\n]+/g, ' ');
  if (trimmed.length === 0 || trimmed.length > AUTOMATED_REPORT_MAX_NAME_LENGTH) {
    throw new Error(`Report name must be between 1 and ${AUTOMATED_REPORT_MAX_NAME_LENGTH} characters.`);
  }
  return trimmed;
}

function normalizeSections(sections: unknown): ReportSection[] {
  if (!Array.isArray(sections) || sections.length === 0) {
    throw new Error('Select at least one report section.');
  }
  const unique = new Set<ReportSection>();
  for (const s of sections) {
    if (!isSection(s)) throw new Error(`Unknown report section "${String(s)}".`);
    unique.add(s);
  }
  return [...unique];
}

function normalizeMemberUuids(uuids: unknown): string[] {
  if (!Array.isArray(uuids) || uuids.length === 0) {
    throw new Error('Select at least one team member recipient.');
  }
  const unique = new Set<string>();
  for (const u of uuids) {
    if (typeof u !== 'string' || !u.trim()) continue;
    unique.add(u.trim());
  }
  if (unique.size === 0) throw new Error('Select at least one team member recipient.');
  return [...unique];
}

function normalizeDeviceSerials(serials: unknown): number[] {
  if (serials === undefined) return [];
  if (!Array.isArray(serials)) throw new Error('deviceSerials must be an array.');
  const unique = new Set<number>();
  for (const s of serials) {
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`Invalid device serial "${String(s)}".`);
    unique.add(n);
  }
  return [...unique];
}

function toAutomatedReport(doc: AutomatedReportDocument): AutomatedReport {
  return {
    id: doc.id,
    teamId: doc.teamId,
    name: doc.name,
    enabled: doc.enabled,
    schedule: doc.schedule,
    recipientMemberUuids: doc.recipientMemberUuids,
    deviceSerials: doc.deviceSerials,
    sections: doc.sections,
    nextRunAt: doc.nextRunAt.getTime(),
    ...(doc.lastRunAt ? { lastRunAt: doc.lastRunAt.getTime() } : {}),
    ...(doc.lastRunStatus ? { lastRunStatus: doc.lastRunStatus } : {}),
    ...(doc.lastRunError ? { lastRunError: doc.lastRunError } : {}),
    runs: (doc.runs ?? []).map((r): ReportRunRecord => ({
      id: r.id,
      startedAt: r.startedAt.getTime(),
      finishedAt: r.finishedAt.getTime(),
      status: r.status,
      periodStart: r.periodStart.getTime(),
      periodEnd: r.periodEnd.getTime(),
      recipientCount: r.recipientCount,
      deliveredCount: r.deliveredCount,
      skippedCount: r.skippedCount,
      ...(r.error ? { error: r.error } : {}),
    })),
    createdByUuid: doc.createdByUuid,
    createdAt: doc.createdAt.getTime(),
    updatedAt: doc.updatedAt.getTime(),
  };
}

export async function listAutomatedReports(teamId: string): Promise<AutomatedReport[]> {
  const col = await getCollection('automatedReports');
  trackMongoOperation('find', AUTOMATED_REPORTS_COLLECTION);
  const docs = await col.find({ teamId }).sort({ updatedAt: -1 }).toArray();
  return docs.map(toAutomatedReport);
}

export async function getAutomatedReport(teamId: string, id: string): Promise<AutomatedReport | null> {
  const col = await getCollection('automatedReports');
  trackMongoOperation('findOne', AUTOMATED_REPORTS_COLLECTION);
  const doc = await col.findOne({ teamId, id });
  return doc ? toAutomatedReport(doc) : null;
}

export async function countAutomatedReportsForTeam(teamId: string): Promise<number> {
  const col = await getCollection('automatedReports');
  trackMongoOperation('countDocuments', AUTOMATED_REPORTS_COLLECTION);
  return col.countDocuments({ teamId });
}

export async function createAutomatedReport(
  teamId: string,
  createdByUuid: string,
  input: CreateAutomatedReportInput,
  maxReports: number,
  now = new Date(),
): Promise<AutomatedReport> {
  const count = await countAutomatedReportsForTeam(teamId);
  if (count >= maxReports) {
    throw new Error(`Your plan allows up to ${maxReports} automated report schedule${maxReports === 1 ? '' : 's'}.`);
  }

  const name = normalizeName(input.name);
  const schedule = normalizeSchedule(input.schedule);
  const recipientMemberUuids = normalizeMemberUuids(input.recipientMemberUuids);
  const deviceSerials = normalizeDeviceSerials(input.deviceSerials);
  const sections = normalizeSections(input.sections);
  const enabled = input.enabled !== undefined ? Boolean(input.enabled) : true;

  const doc: AutomatedReportDocument = {
    id: randomUUID(),
    teamId,
    name,
    enabled,
    schedule,
    recipientMemberUuids,
    deviceSerials,
    sections,
    nextRunAt: computeNextReportRunAt(schedule, now),
    runs: [],
    createdByUuid,
    createdAt: now,
    updatedAt: now,
  };

  const col = await getCollection('automatedReports');
  trackMongoOperation('insertOne', AUTOMATED_REPORTS_COLLECTION);
  await col.insertOne(doc);
  return toAutomatedReport(doc);
}

export async function updateAutomatedReport(
  teamId: string,
  id: string,
  input: UpdateAutomatedReportInput,
  now = new Date(),
): Promise<AutomatedReport | null> {
  const col = await getCollection('automatedReports');
  trackMongoOperation('findOne', AUTOMATED_REPORTS_COLLECTION);
  const existing = await col.findOne({ teamId, id });
  if (!existing) return null;

  const updates: Record<string, unknown> = { updatedAt: now };
  if ('name' in input) updates.name = normalizeName(input.name);
  if ('enabled' in input) {
    if (typeof input.enabled !== 'boolean') throw new Error('enabled must be a boolean.');
    updates.enabled = input.enabled;
  }
  if ('recipientMemberUuids' in input) {
    updates.recipientMemberUuids = normalizeMemberUuids(input.recipientMemberUuids);
  }
  if ('deviceSerials' in input) {
    updates.deviceSerials = normalizeDeviceSerials(input.deviceSerials);
  }
  if ('sections' in input) {
    updates.sections = normalizeSections(input.sections);
  }
  if ('schedule' in input && input.schedule !== undefined) {
    const schedule = normalizeSchedule(input.schedule);
    updates.schedule = schedule;
    updates.nextRunAt = computeNextReportRunAt(schedule, now);
  }

  trackMongoOperation('findOneAndUpdate', AUTOMATED_REPORTS_COLLECTION);
  const updated = await col.findOneAndUpdate(
    { teamId, id },
    { $set: updates },
    { returnDocument: 'after' },
  );
  return updated ? toAutomatedReport(updated) : null;
}

export async function deleteAutomatedReport(teamId: string, id: string): Promise<boolean> {
  const col = await getCollection('automatedReports');
  trackMongoOperation('deleteOne', AUTOMATED_REPORTS_COLLECTION);
  const result = await col.deleteOne({ teamId, id });
  return result.deletedCount === 1;
}

export type ClaimedAutomatedReport = AutomatedReportDocument & {
  leaseToken: string;
};

export async function claimDueAutomatedReport(now = new Date()): Promise<ClaimedAutomatedReport | null> {
  const col = await getCollection('automatedReports');
  const leaseToken = randomUUID();
  trackMongoOperation('findOneAndUpdate', AUTOMATED_REPORTS_COLLECTION);
  const claimed = await col.findOneAndUpdate(
    {
      enabled: true,
      nextRunAt: { $lte: now },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
    },
    {
      $set: {
        leaseToken,
        leaseUntil: new Date(now.getTime() + AUTOMATED_REPORT_LEASE_MS),
        lastRunAt: now,
        lastRunStatus: 'running',
        lastRunError: '',
        updatedAt: now,
      },
    },
    { sort: { nextRunAt: 1 }, returnDocument: 'after' },
  );
  return claimed ? ({ ...claimed, leaseToken } as ClaimedAutomatedReport) : null;
}

export async function claimAutomatedReportById(
  teamId: string,
  id: string,
  now = new Date(),
): Promise<ClaimedAutomatedReport | null> {
  const col = await getCollection('automatedReports');
  const leaseToken = randomUUID();
  trackMongoOperation('findOneAndUpdate', AUTOMATED_REPORTS_COLLECTION);
  const claimed = await col.findOneAndUpdate(
    {
      teamId,
      id,
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
    },
    {
      $set: {
        leaseToken,
        leaseUntil: new Date(now.getTime() + AUTOMATED_REPORT_LEASE_MS),
        lastRunAt: now,
        lastRunStatus: 'running',
        lastRunError: '',
        updatedAt: now,
      },
    },
    { returnDocument: 'after' },
  );
  return claimed ? ({ ...claimed, leaseToken } as ClaimedAutomatedReport) : null;
}

export async function finishAutomatedReportRun(
  claimed: ClaimedAutomatedReport,
  result: {
    status: 'success' | 'error';
    periodStart: Date;
    periodEnd: Date;
    recipientCount: number;
    deliveredCount: number;
    skippedCount: number;
    error?: string;
    advanceSchedule?: boolean;
  },
  now = new Date(),
): Promise<void> {
  const col = await getCollection('automatedReports');
  const filter = { id: claimed.id, teamId: claimed.teamId, leaseToken: claimed.leaseToken };
  const run = {
    id: claimed.leaseToken,
    startedAt: claimed.lastRunAt ?? now,
    finishedAt: now,
    status: result.status,
    periodStart: result.periodStart,
    periodEnd: result.periodEnd,
    recipientCount: result.recipientCount,
    deliveredCount: result.deliveredCount,
    skippedCount: result.skippedCount,
    ...(result.error ? { error: result.error.slice(0, 500) } : {}),
  };
  const set: Record<string, unknown> = {
    lastRunStatus: result.status,
    lastRunError: result.error ? result.error.slice(0, 500) : '',
    updatedAt: now,
  };
  if (result.advanceSchedule !== false) {
    set.nextRunAt = computeNextReportRunAt(claimed.schedule, now);
  }
  trackMongoOperation('updateOne', AUTOMATED_REPORTS_COLLECTION);
  await col.updateOne(filter, {
    $set: set,
    $push: { runs: { $each: [run], $slice: -AUTOMATED_REPORT_MAX_RUNS_STORED } },
    $unset: { leaseUntil: '', leaseToken: '' },
  });
}
