import type { AssistantModelId } from './assistantModels';
import type {
  AssistantToolInput,
  AssistantToolResult,
  AssistantUserQuestion,
} from './assistantTools';
import type { RealtimeNotification } from './notification';
import type { PolicyPublishedEvent } from './policies';

export const ASSISTANT_VARIANTS: AssistantVariant[] = ['lite', 'standard', 'ultra'];
export type AssistantVariant = 'lite' | 'standard' | 'ultra';
export type AssistantSendShortcut = 'enter' | 'shift-enter';

export const ASSISTANT_MODES: AssistantMode[] = ['chat', 'task'];
export type AssistantMode = 'chat' | 'task';

export const ASSISTANT_PERMISSION_LEVELS = ['always-ask', 'sometimes-ask', 'never-ask'] as const;
export type AssistantPermissionLevel = (typeof ASSISTANT_PERMISSION_LEVELS)[number];

export const ASSISTANT_NOTIFICATION_LEVELS = ['always', 'sometimes', 'never'] as const;
export type AssistantNotificationLevel = (typeof ASSISTANT_NOTIFICATION_LEVELS)[number];

export const ASSISTANT_TEMPERATURE_UNITS = ['celsius', 'fahrenheit', 'kelvin'] as const;
export type AssistantTemperatureUnit = (typeof ASSISTANT_TEMPERATURE_UNITS)[number];

export const ASSISTANT_TOOL_PERMISSION_DECISIONS = ['allow_once', 'allow_always', 'deny'] as const;
export type AssistantToolPermissionDecision = (typeof ASSISTANT_TOOL_PERMISSION_DECISIONS)[number];

export const ASSISTANT_TOOL_PERMISSIONS = [
  'not_required',
  'pending',
  'allowed_once',
  'allowed_always',
  'denied',
] as const;
export type AssistantToolPermission = (typeof ASSISTANT_TOOL_PERMISSIONS)[number];

export const ASSISTANT_THINKING_STATUSES = ['pending', 'running', 'done'] as const;
export type AssistantThinkingStatus = (typeof ASSISTANT_THINKING_STATUSES)[number];

export type AssistantThinkingStep = {
  id: string;
  label: string;
  detail?: string;
  status: AssistantThinkingStatus;
  durationMs?: number;
};

export const ASSISTANT_TOOL_STATUSES = [
  'pending',
  'awaiting_permission',
  'running',
  'done',
  'denied',
  'error',
] as const;
export type AssistantToolStatus = (typeof ASSISTANT_TOOL_STATUSES)[number];

export type AssistantToolCall = {
  id: string;
  name: string;
  label?: string;
  status: AssistantToolStatus;
  detail?: string;
  durationMs?: number;
  error?: string;
  /** Character offset in the assistant message content where this tool run occurred. */
  contentOffset?: number;
  /** Records how a permission-gated tool was resolved. */
  permission?: AssistantToolPermission;
  /** Validated arguments the server executed with. */
  input?: AssistantToolInput;
  /** Human-readable preview of a pending mutation, shown before approval. */
  preview?: string;
  /** Result returned by the tool, persisted with the message. */
  result?: AssistantToolResult;
};

export const ASSISTANT_STREAM_PATH = '/ws/assistant';

export type AssistantContextAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  text?: string;
  dataBase64?: string;
};

export type AssistantContextMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
  attachments?: AssistantContextAttachment[];
};

/** Server-authoritative view of how much of a model's context is in use. */
export type AssistantContextUsage = {
  chatId?: string;
  variant: AssistantVariant;
  modelId: AssistantModelId;
  modelLabel: string;
  usedTokens: number;
  budgetTokens: number;
  contextWindowTokens: number;
  maxOutputTokens: number;
  ratio: number;
  thresholdRatio: number;
  messageCount: number;
  includedMessageCount: number;
  compactedMessageCount: number;
  summaryTokens: number;
  compacted: boolean;
};

export type AssistantStreamClientMessage =
  | { type: 'auth'; token: string }
  | {
      type: 'compact';
      requestId: string;
      chatId: string;
      variant: AssistantVariant;
      estimateOnly?: boolean;
    }
  | {
      type: 'stream';
      requestId: string;
      mode?: AssistantMode;
      variant?: AssistantVariant;
      permissionLevel?: AssistantPermissionLevel;
      allowedTools?: string[];
      chatId?: string;
      messageId?: number;
      prompt?: string;
      attachmentIds?: string[];
      notificationLevel?: AssistantNotificationLevel;
      temperatureUnit?: AssistantTemperatureUnit;
    }
  | {
      type: 'tool_permission';
      requestId: string;
      toolId: string;
      decision: AssistantToolPermissionDecision;
    }
  | {
      type: 'tool_response';
      requestId: string;
      toolId: string;
      answers: Record<string, string>;
      customAnswer?: string;
    }
  | { type: 'cancel'; requestId: string };

export type AssistantStreamServerMessage =
  | { type: 'auth_error'; error: string }
  | { type: 'notification'; notification: RealtimeNotification }
  | PolicyPublishedEvent
  | { type: 'thinking'; requestId: string; step: AssistantThinkingStep }
  | { type: 'tool'; requestId: string; tool: AssistantToolCall }
  | { type: 'tool_permission_request'; requestId: string; tool: AssistantToolCall }
  | { type: 'token'; requestId: string; token: string; index?: number }
  | { type: 'done'; requestId: string; durationMs?: number; creditCost?: number }
  | { type: 'safety'; requestId: string; notice: 'refusal' | 'crisis' | 'csam' }
  | { type: 'context'; requestId: string; usage: AssistantContextUsage; summary?: string }
  | { type: 'tool_result'; requestId: string; toolId: string; result: AssistantToolResult }
  | { type: 'user_question'; requestId: string; toolId: string; question: AssistantUserQuestion }
  | { type: 'error'; requestId: string; error: string };

export type AssistantMessageFeedback = 'like' | 'dislike' | null;

export const ASSISTANT_ATTACHMENT_MAX_FILES = 5;
export const ASSISTANT_ATTACHMENT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const ASSISTANT_ATTACHMENT_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const ASSISTANT_ATTACHMENT_ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export type AssistantMemory = {
  id: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  lastAccessedAt: number;
  expiresAt: number;
};

export type AssistantAttachmentStatus = 'uploading' | 'uploaded' | 'error';

export type AssistantAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  createdAt: number;
};

export type AssistantMessageAttachment = AssistantAttachment & {
  status?: AssistantAttachmentStatus;
  error?: string;
};

export type AssistantMessage = {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  attachments?: AssistantMessageAttachment[];
  interrupted?: boolean;
  error?: string;
  /** Safety intervention applied to this message, if any. */
  safetyNotice?: 'refusal' | 'crisis' | 'csam';
  feedback?: AssistantMessageFeedback;
  variant?: AssistantVariant;
  durationMs?: number;
  /** Credits charged by the server for this response. */
  creditCost?: number;
  thinking?: AssistantThinkingStep[];
  tools?: AssistantToolCall[];
  /** Tool calls from this assistant response, kept together in call order. */
  toolGroups?: AssistantToolCall[][];
};

export type AssistantFolder = {
  id: string;
  name: string;
  createdAt: number;
  /** Display position. Legacy folders without it fall back to createdAt. */
  order?: number;
};

export const ASSISTANT_MAX_COMPACTIONS = 50;

/** Server-authored record of one context compaction. */
export type AssistantCompaction = {
  createdAt: number;
  compactedThroughMessageId: number;
  beforeTokens: number;
  afterTokens: number;
};

export type AssistantChecklistItem = {
  id: string;
  text: string;
  completed: boolean;
};

export type AssistantChecklist = {
  title: string;
  items: AssistantChecklistItem[];
  updatedAt: number;
};

export type AssistantChat = {
  id: string;
  title: string;
  folderId: string | null;
  mode: AssistantMode;
  messages: AssistantMessage[];
  createdAt: number;
  updatedAt: number;
  /** Display position within folderId. Legacy chats without it fall back to createdAt. */
  order?: number;
  /** Server-generated summary of messages compacted out of the model context. */
  contextSummary?: string;
  /** Last message id already folded into contextSummary. */
  compactedThroughMessageId?: number;
  /** Server-owned history of context compactions. */
  compactions?: AssistantCompaction[];
  /** Server-owned checklist for this chat or task. */
  checklist?: AssistantChecklist;
};

export type AssistantPreferences = {
  defaultVariant: AssistantVariant;
  sendShortcut: AssistantSendShortcut;
  permissionLevel: AssistantPermissionLevel;
  /** Controls how much cloud-task progress is reported as notifications. */
  notificationLevel: AssistantNotificationLevel;
  /** Tool names the user chose to always allow, persisted across sessions. */
  allowedTools: string[];
  /** Delete chats older than this many days. 0 keeps everything. */
  chatRetentionDays?: number;
  /** Redact PII from stored assistant messages and logs. */
  piiRedactionEnabled?: boolean;
};

export type AssistantState = {
  chats: AssistantChat[];
  folders: AssistantFolder[];
  activeChatId: string | null;
  activeFolderId: string | null;
  activeMode: AssistantMode;
  preferences: AssistantPreferences;
};

export const DEFAULT_ASSISTANT_PREFERENCES: AssistantPreferences = {
  defaultVariant: 'standard',
  sendShortcut: 'enter',
  permissionLevel: 'always-ask',
  notificationLevel: 'always',
  allowedTools: [],
  chatRetentionDays: 0,
  piiRedactionEnabled: true,
};

export const createDefaultAssistantState = (): AssistantState => ({
  chats: [],
  folders: [],
  activeChatId: null,
  activeFolderId: null,
  activeMode: 'chat',
  preferences: { ...DEFAULT_ASSISTANT_PREFERENCES, allowedTools: [] },
});

export type AssistantThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

export type AssistantData = {
  model: AssistantModelId;
  modelLabel: string;
  variantLabel: string;
  description: string;
  thinkingLevel?: AssistantThinkingLevel;
  usageRateMultiplierFromBaseline: number;
};

export const ASSISTANT_DATA: Record<AssistantVariant, AssistantData> = {
  lite: {
    model: 'gemini-3.5-flash-lite',
    modelLabel: 'Gemini 3.5 Flash-Lite (minimal)',
    variantLabel: 'Lite',
    description: 'Fastest for quick questions',
    thinkingLevel: 'minimal',
    usageRateMultiplierFromBaseline: 1,
  },
  standard: {
    model: 'gemini-4-hydrogen',
    modelLabel: 'Gemini 4 Hydrogen (low)',
    variantLabel: 'Standard',
    description: 'Balanced for everyday tasks',
    thinkingLevel: 'low',
    usageRateMultiplierFromBaseline: 5,
  },
  ultra: {
    model: 'gemini-4-neon',
    modelLabel: 'Gemini 4 Neon (high)',
    variantLabel: 'Ultra',
    description: 'Deeper reasoning for hard problems',
    thinkingLevel: 'high',
    usageRateMultiplierFromBaseline: 25,
  },
};

const LEGACY_VARIANT_MAP: Record<string, AssistantVariant> = {
  nano: 'lite',
  lite: 'lite',
  standard: 'standard',
  plus: 'ultra',
  turbo: 'ultra',
  ultra: 'ultra',
};

export function normalizeAssistantVariant(variant: unknown): AssistantVariant {
  if (typeof variant === 'string' && variant in LEGACY_VARIANT_MAP) {
    return LEGACY_VARIANT_MAP[variant]!;
  }
  return 'standard';
}

export function getAssistantData(variant: unknown): AssistantData {
  return ASSISTANT_DATA[normalizeAssistantVariant(variant)];
}
