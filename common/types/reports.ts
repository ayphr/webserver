export const REPORT_FREQUENCIES = ['daily', 'weekly', 'monthly'] as const;
export type ReportFrequency = (typeof REPORT_FREQUENCIES)[number];

export const REPORT_SECTIONS = [
  'summary',
  'uptime',
  'alerts',
  'metrics',
] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

export const REPORT_SECTION_LABELS: Record<ReportSection, string> = {
  summary: 'Executive summary & KPIs',
  uptime: 'Device uptime & connectivity',
  alerts: 'Alert & incident log',
  metrics: 'Per-device metric tables & trend charts',
};

export const REPORT_RUN_STATUSES = ['running', 'success', 'error'] as const;
export type ReportRunStatus = (typeof REPORT_RUN_STATUSES)[number];

export type ReportSchedule = {
  frequency: ReportFrequency;
  /** 0-23 hour in `timezone`. */
  hour: number;
  /** 0-59 minute in `timezone`. */
  minute: number;
  /** 0 (Sun) - 6 (Sat), used when frequency === 'weekly'. */
  dayOfWeek?: number;
  /** 1-28, used when frequency === 'monthly'. */
  dayOfMonth?: number;
  /** IANA timezone identifier, e.g. 'Australia/Sydney' or 'UTC'. */
  timezone: string;
};

export type ReportRunRecord = {
  id: string;
  startedAt: number;
  finishedAt: number;
  status: 'success' | 'error';
  periodStart: number;
  periodEnd: number;
  recipientCount: number;
  deliveredCount: number;
  skippedCount: number;
  error?: string;
};

export type AutomatedReport = {
  id: string;
  teamId: string;
  name: string;
  enabled: boolean;
  schedule: ReportSchedule;
  /** Team member UUIDs who receive the PDF report at their account email. */
  recipientMemberUuids: string[];
  /** Empty array means all devices in the team. */
  deviceSerials: number[];
  sections: ReportSection[];
  nextRunAt: number;
  lastRunAt?: number;
  lastRunStatus?: ReportRunStatus;
  lastRunError?: string;
  runs: ReportRunRecord[];
  createdByUuid: string;
  createdAt: number;
  updatedAt: number;
};

export type CreateAutomatedReportInput = {
  name: string;
  enabled?: boolean;
  schedule: ReportSchedule;
  recipientMemberUuids: string[];
  deviceSerials?: number[];
  sections: ReportSection[];
};

export type UpdateAutomatedReportInput = Partial<CreateAutomatedReportInput>;
