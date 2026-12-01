import type { AssistantMessage, AssistantMessageAttachment, AssistantToolCall } from '@common';

export type LiveAssistantMessage = AssistantMessage & {
  liveDurationMs?: number;
  liveTokensPerSecond?: number;
  /** Running estimate of the credits this response will cost. */
  liveCreditCost?: number;
  /** Client-only grouping of tool calls by consecutive runs in the stream. */
  toolGroups?: AssistantToolCall[][];
};

export type QueuedAssistantMessage = {
  text: string;
  attachments: AssistantMessageAttachment[];
};

export type AssistantRunStatus =
  | 'working'
  | 'waiting_tool'
  | 'needs_approval'
  | 'needs_answer'
  | 'recovering';

export type AssistantRunActivity = {
  chatId: string;
  startedAt: number;
  status: AssistantRunStatus;
  waitingStartedAt?: number;
};

export type AssistantStreamRecovery = {
  chatId: string;
  messageId: number;
  retryAvailable: boolean;
  detail?: string;
};

export type AssistantChatAction =
  | { type: 'new'; token: number }
  | { type: 'open'; token: number; chatId: string };
