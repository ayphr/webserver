import {
  ASSISTANT_NOTIFICATION_LEVELS,
  ASSISTANT_PERMISSION_LEVELS,
  ASSISTANT_TEMPERATURE_UNITS,
  ASSISTANT_TOOL_PERMISSION_DECISIONS,
  type AssistantContextUsage,
  type AssistantMode,
  type AssistantNotificationLevel,
  type AssistantPermissionLevel,
  type AssistantTemperatureUnit,
  type AssistantThinkingStep,
  type AssistantToolCall,
  type AssistantToolPermissionDecision,
  type AssistantToolResult,
  type AssistantUserQuestion,
  type AssistantVariant,
  type RealtimeNotification,
  type RealtimeServerMessage,
} from '@common';
import { realtimeStream } from './realtimeStream';

/**
 * Token events can arrive duplicated or out of order. Hold them until the next
 * expected index is available so the rendered answer is assembled in order.
 */
export class OrderedTokenBuffer {
  private nextIndex = 0;
  private readonly pending = new Map<number, string>();

  /** Returns every token that is now safe to append, in stream order. */
  push(token: string, index?: number): string[] {
    const hasIndex = typeof index === 'number' && Number.isInteger(index) && index >= 0;
    const tokenIndex = hasIndex ? (index as number) : this.nextIndex;
    if (tokenIndex < this.nextIndex || this.pending.has(tokenIndex)) return [];

    this.pending.set(tokenIndex, token);
    const ready: string[] = [];
    while (this.pending.has(this.nextIndex)) {
      ready.push(this.pending.get(this.nextIndex) as string);
      this.pending.delete(this.nextIndex);
      this.nextIndex += 1;
    }
    return ready;
  }

  /** Releases any buffered tail in index order when the stream settles. */
  flush(): string[] {
    const indexes = [...this.pending.keys()].sort((a, b) => a - b);
    const ready = indexes.map((index) => this.pending.get(index) as string);
    this.pending.clear();
    if (indexes.length > 0) this.nextIndex = Math.max(this.nextIndex, (indexes.at(-1) as number) + 1);
    return ready;
  }

  reset() {
    this.nextIndex = 0;
    this.pending.clear();
  }

  get pendingCount() {
    return this.pending.size;
  }
}

export type AssistantStreamHandlers = {
  onToken: (requestId: string, token: string, index?: number) => void;
  onThinking?: (requestId: string, step: AssistantThinkingStep) => void;
  onTool?: (requestId: string, tool: AssistantToolCall) => void;
  onToolPermissionRequest?: (requestId: string, tool: AssistantToolCall) => void;
  onSafety?: (requestId: string, notice: 'refusal' | 'crisis' | 'csam') => void;
  onContext?: (requestId: string, usage: AssistantContextUsage, summary?: string) => void;
  onToolResult?: (requestId: string, toolId: string, result: AssistantToolResult) => void;
  onUserQuestion?: (requestId: string, toolId: string, question: AssistantUserQuestion) => void;
  onNotification?: (notification: RealtimeNotification) => void;
  onDone: (requestId: string, durationMs?: number, creditCost?: number) => void;
  onError?: (requestId: string, error: string) => void;
};

export type AssistantStreamOptions = {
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
};

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && values.includes(value as T);

/**
 * Thin assistant-specific adapter over the single global `realtimeStream` WebSocket.
 */
export class AssistantStreamClient {
  private readonly handlers: AssistantStreamHandlers;
  private readonly active = new Set<string>();
  private readonly unsubscribers: Array<() => void>;

  constructor(handlers: AssistantStreamHandlers) {
    this.handlers = handlers;
    this.unsubscribers = [
      realtimeStream.onMessage(this.handleMessage),
      realtimeStream.onAuthError(this.handleAuthError),
      realtimeStream.onDisconnect(this.handleDisconnect),
    ];
  }

  private readonly handleMessage = (parsed: RealtimeServerMessage) => {
    if (
      parsed.type === 'auth_error' ||
      parsed.type === 'policy.published' ||
      parsed.type === 'system_controls.updated' ||
      parsed.type === 'data.updated'
    ) {
      return;
    }

    if (parsed.type === 'notification') {
      this.handlers.onNotification?.(parsed.notification);
      return;
    }

    if (parsed.type === 'context') {
      this.handlers.onContext?.(parsed.requestId, parsed.usage, parsed.summary);
      return;
    }
    if (parsed.type === 'tool_result') {
      this.handlers.onToolResult?.(parsed.requestId, parsed.toolId, parsed.result);
      return;
    }
    if (parsed.type === 'user_question') {
      this.handlers.onUserQuestion?.(parsed.requestId, parsed.toolId, parsed.question);
      return;
    }
    if (parsed.type === 'thinking') {
      this.handlers.onThinking?.(parsed.requestId, parsed.step);
      return;
    }
    if (parsed.type === 'tool') {
      this.handlers.onTool?.(parsed.requestId, parsed.tool);
      return;
    }
    if (parsed.type === 'tool_permission_request') {
      this.handlers.onToolPermissionRequest?.(parsed.requestId, parsed.tool);
      return;
    }
    if (parsed.type === 'token') {
      this.handlers.onToken(parsed.requestId, parsed.token, parsed.index);
      return;
    }

    this.active.delete(parsed.requestId);
    if (parsed.type === 'safety') this.handlers.onSafety?.(parsed.requestId, parsed.notice);
    if (parsed.type === 'done') this.handlers.onDone(parsed.requestId, parsed.durationMs, parsed.creditCost);
    else if (parsed.type === 'error') this.handlers.onError?.(parsed.requestId, parsed.error);
  };

  private readonly handleAuthError = (error: string) => {
    const requestIds = [...this.active];
    this.active.clear();
    for (const requestId of requestIds) {
      this.handlers.onError?.(requestId, error);
    }
  };

  private readonly handleDisconnect = () => {
    if (this.active.size === 0) return;
    const requestIds = [...this.active];
    this.active.clear();
    for (const requestId of requestIds) {
      this.handlers.onError?.(requestId, 'Stream disconnected');
    }
  };

  stream(requestId: string, options: AssistantStreamOptions = {}) {
    this.active.add(requestId);
    realtimeStream.send({
      type: 'stream',
      requestId,
      mode: options.mode,
      variant: options.variant,
      permissionLevel: isOneOf(ASSISTANT_PERMISSION_LEVELS, options.permissionLevel)
        ? options.permissionLevel
        : undefined,
      allowedTools: Array.isArray(options.allowedTools)
        ? options.allowedTools.filter((tool): tool is string => typeof tool === 'string')
        : undefined,
      chatId: options.chatId || undefined,
      messageId:
        typeof options.messageId === 'number' && Number.isInteger(options.messageId)
          ? options.messageId
          : undefined,
      prompt: options.prompt || undefined,
      attachmentIds:
        Array.isArray(options.attachmentIds) && options.attachmentIds.length > 0
          ? options.attachmentIds.filter((id): id is string => typeof id === 'string')
          : undefined,
      notificationLevel: isOneOf(ASSISTANT_NOTIFICATION_LEVELS, options.notificationLevel)
        ? options.notificationLevel
        : undefined,
      temperatureUnit: isOneOf(ASSISTANT_TEMPERATURE_UNITS, options.temperatureUnit)
        ? options.temperatureUnit
        : undefined,
    });
  }

  respondToToolPermission(
    requestId: string,
    toolId: string,
    decision: AssistantToolPermissionDecision,
  ) {
    if (!isOneOf(ASSISTANT_TOOL_PERMISSION_DECISIONS, decision)) return;
    realtimeStream.send({ type: 'tool_permission', requestId, toolId, decision });
  }

  compact(requestId: string, chatId: string, variant: AssistantVariant, estimateOnly = false) {
    realtimeStream.send({ type: 'compact', requestId, chatId, variant, ...(estimateOnly ? { estimateOnly: true } : {}) });
  }

  respondToTool(
    requestId: string,
    toolId: string,
    answers: Record<string, string>,
    customAnswer?: string,
  ) {
    realtimeStream.send({ type: 'tool_response', requestId, toolId, answers, customAnswer });
  }

  cancel(requestId: string) {
    this.active.delete(requestId);
    realtimeStream.send({ type: 'cancel', requestId });
  }

  close() {
    this.active.clear();
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers.length = 0;
  }
}
