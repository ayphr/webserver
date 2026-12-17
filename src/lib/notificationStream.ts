import {
  ASSISTANT_STREAM_PATH,
  NOTIFICATION_TYPES,
  PUBLISHED_POLICY_KEYS,
  type PolicyPublishedEvent,
  type RealtimeNotification,
} from '@common';
import { API_BASE_URL, api } from './api';

const isRealtimeNotification = (value: unknown): value is RealtimeNotification => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const notification = value as Record<string, unknown>;
  return (
    typeof notification.id === 'string' &&
    typeof notification.type === 'string' &&
    NOTIFICATION_TYPES.includes(notification.type as never) &&
    typeof notification.title === 'string' &&
    typeof notification.message === 'string' &&
    (notification.link === undefined || typeof notification.link === 'string') &&
    typeof notification.createdAt === 'string'
  );
};

const isPolicyPublishedEvent = (value: unknown): value is PolicyPublishedEvent => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const event = value as Record<string, unknown>;
  if (event.type !== 'policy.published' || typeof event.publishedAt !== 'string' || !Array.isArray(event.policies)) {
    return false;
  }
  return event.policies.every((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return false;
    const item = entry as Record<string, unknown>;
    return (
      typeof item.key === 'string' &&
      PUBLISHED_POLICY_KEYS.includes(item.key as never) &&
      typeof item.version === 'number' &&
      typeof item.updatedDate === 'string' &&
      typeof item.material === 'boolean'
    );
  });
};

export class NotificationStreamClient {
  private readonly url: string;
  private readonly onNotification: (notification: RealtimeNotification) => void;
  private readonly onPolicyPublished?: (event: PolicyPublishedEvent) => void;
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectionStableTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private stopped = true;

  constructor(
    onNotification: (notification: RealtimeNotification) => void,
    onPolicyPublished?: (event: PolicyPublishedEvent) => void,
  ) {
    this.onNotification = onNotification;
    this.onPolicyPublished = onPolicyPublished;
    this.url = `${API_BASE_URL.replace(/^http/, 'ws')}${ASSISTANT_STREAM_PATH}`;
  }

  connect() {
    this.stopped = false;
    this.open();
  }

  close() {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.connectionStableTimer) clearTimeout(this.connectionStableTimer);
    this.reconnectTimer = null;
    this.connectionStableTimer = null;
    this.socket?.close();
    this.socket = null;
  }

  private open() {
    if (this.stopped) return;
    const socket = new WebSocket(this.url);
    this.socket = socket;

    socket.onopen = () => {
      this.connectionStableTimer = setTimeout(() => {
        this.reconnectAttempt = 0;
        this.connectionStableTimer = null;
      }, 10_000);
      socket.send(JSON.stringify({ type: 'auth', token: api.getAuthToken() ?? '' }));
    };

    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return;
      const message = parsed as Record<string, unknown>;
      if (message.type === 'auth_error') {
        this.close();
        return;
      }
      if (message.type === 'notification' && isRealtimeNotification(message.notification)) {
        this.onNotification(message.notification);
      } else if (isPolicyPublishedEvent(message)) {
        this.onPolicyPublished?.(message);
      }
    };

    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.connectionStableTimer) clearTimeout(this.connectionStableTimer);
      this.connectionStableTimer = null;
      this.scheduleReconnect();
    };

    socket.onerror = () => socket.close();
  }

  private scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const delay = Math.min(1000 * 2 ** this.reconnectAttempt, 30_000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }
}
