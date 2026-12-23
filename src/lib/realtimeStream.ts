import {
  ASSISTANT_THINKING_STATUSES,
  ASSISTANT_TOOL_PERMISSIONS,
  ASSISTANT_TOOL_STATUSES,
  ASSISTANT_VARIANTS,
  DATA_UPDATE_SCOPES,
  NOTIFICATION_TYPES,
  PUBLISHED_POLICY_KEYS,
  REALTIME_STREAM_PATH,
  isAssistantModelId,
  type AssistantContextUsage,
  type AssistantThinkingStep,
  type AssistantThinkingStatus,
  type AssistantToolCall,
  type AssistantToolPermission,
  type AssistantToolResult,
  type AssistantToolStatus,
  type AssistantUserQuestion,
  type DataUpdatedEvent,
  type PolicyPublishedEvent,
  type PublicSystemControls,
  type RealtimeClientMessage,
  type RealtimeNotification,
  type RealtimeServerMessage,
  type SystemControlsUpdatedEvent,
} from '@common';
import { API_BASE_URL } from './api';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStringRecord = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((item) => typeof item === 'string');

const isThinkingStatus = (value: unknown): value is AssistantThinkingStatus =>
  typeof value === 'string' && ASSISTANT_THINKING_STATUSES.includes(value as AssistantThinkingStatus);

const isToolStatus = (value: unknown): value is AssistantToolStatus =>
  typeof value === 'string' && ASSISTANT_TOOL_STATUSES.includes(value as AssistantToolStatus);

const isToolPermission = (value: unknown): value is AssistantToolPermission =>
  typeof value === 'string' && ASSISTANT_TOOL_PERMISSIONS.includes(value as AssistantToolPermission);

const isThinkingStep = (value: unknown): value is AssistantThinkingStep => {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || typeof value.label !== 'string') return false;
  if (!isThinkingStatus(value.status)) return false;
  if (value.detail !== undefined && typeof value.detail !== 'string') return false;
  return value.durationMs === undefined || (typeof value.durationMs === 'number' && Number.isFinite(value.durationMs));
};

const isToolCall = (value: unknown): value is AssistantToolCall => {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') return false;
  if (!isToolStatus(value.status)) return false;
  if (value.label !== undefined && typeof value.label !== 'string') return false;
  if (value.detail !== undefined && typeof value.detail !== 'string') return false;
  if (value.error !== undefined && typeof value.error !== 'string') return false;
  if (value.permission !== undefined && !isToolPermission(value.permission)) return false;
  return value.durationMs === undefined || (typeof value.durationMs === 'number' && Number.isFinite(value.durationMs));
};

const isContextUsage = (value: unknown): value is AssistantContextUsage => {
  if (!isRecord(value)) return false;
  const numbers = [
    'usedTokens',
    'budgetTokens',
    'contextWindowTokens',
    'maxOutputTokens',
    'ratio',
    'thresholdRatio',
    'messageCount',
    'includedMessageCount',
    'compactedMessageCount',
    'summaryTokens',
  ];
  if (!numbers.every((key) => typeof value[key] === 'number' && Number.isFinite(value[key]))) {
    return false;
  }
  if (typeof value.variant !== 'string' || !ASSISTANT_VARIANTS.includes(value.variant as never)) {
    return false;
  }
  if (typeof value.modelId !== 'string' || !isAssistantModelId(value.modelId)) return false;
  if (typeof value.modelLabel !== 'string' || typeof value.compacted !== 'boolean') return false;
  return value.chatId === undefined || typeof value.chatId === 'string';
};

const isUserQuestion = (value: unknown): value is AssistantUserQuestion => {
  if (!isRecord(value) || typeof value.prompt !== 'string') return false;
  if (typeof value.customAnswerAllowed !== 'boolean' || !Array.isArray(value.steps)) return false;
  return value.steps.every((step) => {
    if (!isRecord(step) || typeof step.id !== 'string' || typeof step.prompt !== 'string') {
      return false;
    }
    if (!Array.isArray(step.suggestedAnswers)) return false;
    if (!step.suggestedAnswers.every((answer) => typeof answer === 'string')) return false;
    return step.recommendedAnswer === undefined || typeof step.recommendedAnswer === 'string';
  });
};

const isToolResult = (value: unknown): value is AssistantToolResult => {
  if (!isRecord(value)) return false;
  if (typeof value.toolId !== 'string' || typeof value.name !== 'string') return false;
  if (value.status !== 'ok' && value.status !== 'error') return false;
  if (typeof value.summary !== 'string') return false;
  if (value.error !== undefined && typeof value.error !== 'string') return false;
  if (value.answers !== undefined && !isStringRecord(value.answers)) return false;
  return value.question === undefined || isUserQuestion(value.question);
};

const isRealtimeNotification = (value: unknown): value is RealtimeNotification =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.type === 'string' &&
  NOTIFICATION_TYPES.includes(value.type as never) &&
  typeof value.title === 'string' &&
  typeof value.message === 'string' &&
  (value.link === undefined || typeof value.link === 'string') &&
  typeof value.createdAt === 'string';

const isPolicyPublishedEvent = (value: unknown): value is PolicyPublishedEvent => {
  if (!isRecord(value)) return false;
  if (value.type !== 'policy.published' || typeof value.publishedAt !== 'string' || !Array.isArray(value.policies)) {
    return false;
  }
  return value.policies.every((entry) => {
    if (!isRecord(entry)) return false;
    return (
      typeof entry.key === 'string' &&
      PUBLISHED_POLICY_KEYS.includes(entry.key as never) &&
      typeof entry.version === 'number' &&
      typeof entry.updatedDate === 'string' &&
      typeof entry.material === 'boolean'
    );
  });
};

const isPublicSystemControls = (value: unknown): value is PublicSystemControls =>
  isRecord(value) &&
  typeof value.globalSignUpsEnabled === 'boolean' &&
  typeof value.irisEnabled === 'boolean' &&
  typeof value.queriesEnabled === 'boolean' &&
  typeof value.automationsEnabled === 'boolean' &&
  typeof value.globalServiceSuspension === 'boolean' &&
  (value.updatedAt === undefined || typeof value.updatedAt === 'string');

const isSystemControlsUpdatedEvent = (value: unknown): value is SystemControlsUpdatedEvent =>
  isRecord(value) &&
  value.type === 'system_controls.updated' &&
  isPublicSystemControls(value.controls);

const isDataUpdatedEvent = (value: unknown): value is DataUpdatedEvent =>
  isRecord(value) &&
  value.type === 'data.updated' &&
  typeof value.scope === 'string' &&
  DATA_UPDATE_SCOPES.includes(value.scope as never) &&
  (value.serial === undefined || (typeof value.serial === 'number' && Number.isFinite(value.serial)));

const isServerMessage = (value: unknown): value is RealtimeServerMessage => {
  if (!isRecord(value)) return false;
  if (value.type === 'auth_error') return typeof value.error === 'string';
  if (value.type === 'notification') return isRealtimeNotification(value.notification);
  if (isPolicyPublishedEvent(value)) return true;
  if (isSystemControlsUpdatedEvent(value)) return true;
  if (isDataUpdatedEvent(value)) return true;

  if (typeof value.requestId !== 'string') return false;
  if (value.type === 'thinking') return isThinkingStep(value.step);
  if (value.type === 'tool') return isToolCall(value.tool);
  if (value.type === 'tool_permission_request') return isToolCall(value.tool);
  if (value.type === 'token') {
    return (
      typeof value.token === 'string' &&
      (value.index === undefined || (typeof value.index === 'number' && Number.isInteger(value.index) && value.index >= 0))
    );
  }
  if (value.type === 'done') {
    return (
      (value.durationMs === undefined ||
        (typeof value.durationMs === 'number' && Number.isFinite(value.durationMs))) &&
      (value.creditCost === undefined ||
        (typeof value.creditCost === 'number' && Number.isFinite(value.creditCost)))
    );
  }
  if (value.type === 'safety') {
    return value.notice === 'refusal' || value.notice === 'crisis' || value.notice === 'csam';
  }
  if (value.type === 'context') {
    return (
      isContextUsage(value.usage) &&
      (value.summary === undefined || typeof value.summary === 'string')
    );
  }
  if (value.type === 'tool_result') {
    return typeof value.toolId === 'string' && isToolResult(value.result);
  }
  if (value.type === 'user_question') {
    return typeof value.toolId === 'string' && isUserQuestion(value.question);
  }
  return value.type === 'error' && typeof value.error === 'string';
};

type MessageHandler = (message: RealtimeServerMessage) => void;
type NotificationHandler = (notification: RealtimeNotification) => void;
type PolicyPublishedHandler = (event: PolicyPublishedEvent) => void;
type SystemControlsUpdatedHandler = (event: SystemControlsUpdatedEvent) => void;
type DataUpdatedHandler = (event: DataUpdatedEvent) => void;
type AuthErrorHandler = (error: string) => void;
type DisconnectHandler = () => void;
export type RealtimeConnectionStatus = 'connected' | 'connecting' | 'disconnected';
type ConnectionStatusHandler = (status: RealtimeConnectionStatus) => void;

/**
 * Single global WebSocket connection shared across the entire app for
 * notifications, policy publications, staff system control updates, and Iris streaming.
 */
export class RealtimeStreamClient {
  private readonly url: string;
  private socket: WebSocket | null = null;
  private pending: RealtimeClientMessage[] = [];
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectionStableTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private retainCount = 0;
  private authFailed = false;
  private status: RealtimeConnectionStatus = 'disconnected';

  private readonly messageHandlers = new Set<MessageHandler>();
  private readonly notificationHandlers = new Set<NotificationHandler>();
  private readonly policyPublishedHandlers = new Set<PolicyPublishedHandler>();
  private readonly systemControlsUpdatedHandlers = new Set<SystemControlsUpdatedHandler>();
  private readonly dataUpdatedHandlers = new Set<DataUpdatedHandler>();
  private readonly authErrorHandlers = new Set<AuthErrorHandler>();
  private readonly disconnectHandlers = new Set<DisconnectHandler>();
  private readonly statusHandlers = new Set<ConnectionStatusHandler>();

  constructor(url = `${API_BASE_URL.replace(/^http/, 'ws')}${REALTIME_STREAM_PATH}`) {
    this.url = url;
  }

  getConnectionStatus(): RealtimeConnectionStatus {
    return this.status;
  }

  onConnectionChange(handler: ConnectionStatusHandler): () => void {
    this.statusHandlers.add(handler);
    handler(this.status);
    return () => this.statusHandlers.delete(handler);
  }

  private setStatus(next: RealtimeConnectionStatus) {
    if (this.status === next) return;
    this.status = next;
    for (const handler of this.statusHandlers) handler(next);
  }

  /** Keeps the shared connection open and auto-reconnecting until the returned releaser is called. */
  retain(): () => void {
    this.retainCount += 1;
    this.authFailed = false;
    this.open();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.retainCount = Math.max(0, this.retainCount - 1);
      if (this.retainCount === 0) {
        this.close();
      }
    };
  }

  send(message: RealtimeClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
      return;
    }
    this.pending.push(message);
    this.authFailed = false;
    this.open();
  }

  onMessage(handler: MessageHandler): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onNotification(handler: NotificationHandler): () => void {
    this.notificationHandlers.add(handler);
    return () => this.notificationHandlers.delete(handler);
  }

  onPolicyPublished(handler: PolicyPublishedHandler): () => void {
    this.policyPublishedHandlers.add(handler);
    return () => this.policyPublishedHandlers.delete(handler);
  }

  onSystemControlsUpdated(handler: SystemControlsUpdatedHandler): () => void {
    this.systemControlsUpdatedHandlers.add(handler);
    return () => this.systemControlsUpdatedHandlers.delete(handler);
  }

  onDataUpdated(handler: DataUpdatedHandler): () => void {
    this.dataUpdatedHandlers.add(handler);
    return () => this.dataUpdatedHandlers.delete(handler);
  }

  onAuthError(handler: AuthErrorHandler): () => void {
    this.authErrorHandlers.add(handler);
    return () => this.authErrorHandlers.delete(handler);
  }

  onDisconnect(handler: DisconnectHandler): () => void {
    this.disconnectHandlers.add(handler);
    return () => this.disconnectHandlers.delete(handler);
  }

  private open() {
    if (
      this.authFailed ||
      (this.socket &&
        (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING))
    ) {
      return;
    }

    const socket = new WebSocket(this.url);
    this.socket = socket;
    this.setStatus('connecting');

    socket.onopen = () => {
      this.setStatus('connected');
      this.connectionStableTimer = setTimeout(() => {
        this.reconnectAttempt = 0;
        this.connectionStableTimer = null;
      }, 10_000);
      const queued = this.pending;
      this.pending = [];
      for (const message of queued) socket.send(JSON.stringify(message));
    };

    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!isServerMessage(parsed)) return;

      if (parsed.type === 'auth_error') {
        this.authFailed = true;
        this.close();
        for (const handler of this.authErrorHandlers) handler(parsed.error);
        return;
      }

      if (parsed.type === 'notification') {
        for (const handler of this.notificationHandlers) handler(parsed.notification);
      } else if (parsed.type === 'policy.published') {
        for (const handler of this.policyPublishedHandlers) handler(parsed);
      } else if (parsed.type === 'system_controls.updated') {
        for (const handler of this.systemControlsUpdatedHandlers) handler(parsed);
      } else if (parsed.type === 'data.updated') {
        for (const handler of this.dataUpdatedHandlers) handler(parsed);
      }

      for (const handler of this.messageHandlers) handler(parsed);
    };

    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.pending = [];
      if (this.connectionStableTimer) clearTimeout(this.connectionStableTimer);
      this.connectionStableTimer = null;
      this.setStatus('disconnected');
      for (const handler of this.disconnectHandlers) handler();
      this.scheduleReconnect();
    };

    socket.onerror = () => socket.close();
  }

  private scheduleReconnect() {
    if (this.retainCount <= 0 || this.authFailed || this.reconnectTimer) return;
    const delay = Math.min(1000 * 2 ** this.reconnectAttempt, 30_000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  private close() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.connectionStableTimer) clearTimeout(this.connectionStableTimer);
    this.reconnectTimer = null;
    this.connectionStableTimer = null;
    this.pending = [];
    const socket = this.socket;
    this.socket = null;
    this.setStatus('disconnected');
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
  }
}

export const realtimeStream = new RealtimeStreamClient();
