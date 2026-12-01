export const ASSISTANT_AUTOMATION_INTERVALS = [60, 360, 720, 1_440, 10_080] as const;
export type AssistantAutomationInterval = (typeof ASSISTANT_AUTOMATION_INTERVALS)[number];

export const ASSISTANT_AUTOMATION_DELIVERIES = ['push', 'email', 'both'] as const;
export type AssistantAutomationDelivery = (typeof ASSISTANT_AUTOMATION_DELIVERIES)[number];

export type AssistantAutomationRunStatus = 'running' | 'success' | 'error';

export type AssistantAutomationRun = {
  id: string;
  startedAt: number;
  finishedAt: number;
  status: 'success' | 'error';
  summary?: string;
  error?: string;
};

export type AssistantAutomation = {
  id: string;
  title: string;
  prompt: string;
  intervalMinutes: AssistantAutomationInterval;
  delivery: AssistantAutomationDelivery;
  enabled: boolean;
  nextRunAt: number;
  lastRunAt?: number;
  lastRunStatus?: AssistantAutomationRunStatus;
  lastRunSummary?: string;
  lastRunError?: string;
  runs: AssistantAutomationRun[];
  createdAt: number;
  updatedAt: number;
};

export type AssistantAutomationPayload = {
  automations: AssistantAutomation[];
};
