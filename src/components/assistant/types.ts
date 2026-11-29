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

export type AssistantChatAction =
  | { type: 'new'; token: number }
  | { type: 'open'; token: number; chatId: string };
