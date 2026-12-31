import Redis from 'ioredis';
import type { DataUpdateScope, RealtimeNotification } from '@common';
import { REDIS_URL } from '../env';
import { publishDataUpdateToScope, publishDataUpdateToUser } from './dataRealtime';
import { createLogger } from './logger';
import { publishRealtimeNotification } from './notificationRealtime';
import { getRedis } from './redis';

const log = createLogger('realtime-bridge');

export const REALTIME_CHANNELS = {
  notifications: 'ayphr:realtime:notifications',
  data: 'ayphr:realtime:data',
  queries: 'ayphr:realtime:queries',
} as const;

export type NotificationBridgeMessage = {
  kind: 'notification';
  userUuid: string;
  notification: RealtimeNotification;
};

export type DataUpdateBridgeMessage =
  | {
      kind: 'data.user';
      userUuid: string;
      scope: DataUpdateScope;
      serial?: number;
    }
  | {
      kind: 'data.scope';
      scopeUuid: string;
      scope: DataUpdateScope;
      serial?: number;
    };

export type QueryCompletionBridgeMessage = {
  kind: 'query.completed';
  queryId: string;
  userUuid: string;
  status: 'ok' | 'error';
  rowCount?: number;
  error?: string;
  completedAt: string;
};

export type RealtimeBridgeMessage =
  | NotificationBridgeMessage
  | DataUpdateBridgeMessage
  | QueryCompletionBridgeMessage;

export type QueryCompletionListener = (event: QueryCompletionBridgeMessage) => void;

const queryListeners = new Map<string, Set<QueryCompletionListener>>();
let subscriber: Redis | null = null;
let bridgeStarted = false;

export function subscribeToQueryCompletion(
  queryId: string,
  listener: QueryCompletionListener,
): () => void {
  const listeners = queryListeners.get(queryId) ?? new Set<QueryCompletionListener>();
  listeners.add(listener);
  queryListeners.set(queryId, listeners);

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) queryListeners.delete(queryId);
  };
}

export function handleRealtimeBridgeMessage(channel: string, raw: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    log.warn({ channel }, 'ignoring invalid JSON on realtime bridge channel');
    return false;
  }

  if (typeof parsed !== 'object' || parsed === null) return false;
  const message = parsed as Partial<RealtimeBridgeMessage>;

  if (channel === REALTIME_CHANNELS.notifications && message.kind === 'notification') {
    if (typeof message.userUuid === 'string' && message.notification) {
      publishRealtimeNotification(message.notification, message.userUuid);
      return true;
    }
    return false;
  }

  if (channel === REALTIME_CHANNELS.data) {
    if (message.kind === 'data.user' && typeof message.userUuid === 'string' && message.scope) {
      publishDataUpdateToUser(message.userUuid, message.scope, message.serial);
      return true;
    }
    if (message.kind === 'data.scope' && typeof message.scopeUuid === 'string' && message.scope) {
      publishDataUpdateToScope(message.scopeUuid, message.scope, message.serial);
      return true;
    }
    return false;
  }

  if (channel === REALTIME_CHANNELS.queries && message.kind === 'query.completed') {
    if (typeof message.queryId === 'string') {
      for (const listener of queryListeners.get(message.queryId) ?? []) {
        listener(message as QueryCompletionBridgeMessage);
      }
      return true;
    }
    return false;
  }

  return false;
}

async function publishMessage(channel: string, message: RealtimeBridgeMessage): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return false;
  try {
    await redis.publish(channel, JSON.stringify(message));
    return true;
  } catch (error) {
    log.warn({ error, channel }, 'failed to publish realtime bridge event');
    return false;
  }
}

export async function publishNotificationBridgeEvent(
  userUuid: string,
  notification: RealtimeNotification,
): Promise<boolean> {
  publishRealtimeNotification(notification, userUuid);
  return publishMessage(REALTIME_CHANNELS.notifications, {
    kind: 'notification',
    userUuid,
    notification,
  });
}

export async function publishDataUpdateToUserBridge(
  userUuid: string,
  scope: DataUpdateScope,
  serial?: number,
): Promise<boolean> {
  publishDataUpdateToUser(userUuid, scope, serial);
  return publishMessage(REALTIME_CHANNELS.data, {
    kind: 'data.user',
    userUuid,
    scope,
    ...(serial === undefined ? {} : { serial }),
  });
}

export async function publishDataUpdateToScopeBridge(
  scopeUuid: string,
  scope: DataUpdateScope,
  serial?: number,
): Promise<boolean> {
  publishDataUpdateToScope(scopeUuid, scope, serial);
  return publishMessage(REALTIME_CHANNELS.data, {
    kind: 'data.scope',
    scopeUuid,
    scope,
    ...(serial === undefined ? {} : { serial }),
  });
}

export async function publishQueryCompletionEvent(
  event: Omit<QueryCompletionBridgeMessage, 'kind'>,
): Promise<boolean> {
  const message: QueryCompletionBridgeMessage = {
    kind: 'query.completed',
    ...event,
  };
  for (const listener of queryListeners.get(event.queryId) ?? []) {
    listener(message);
  }
  return publishMessage(REALTIME_CHANNELS.queries, message);
}

export function startRealtimeBridge(): () => Promise<void> {
  if (bridgeStarted || !REDIS_URL) {
    return async () => {};
  }
  bridgeStarted = true;

  subscriber = new Redis(REDIS_URL, {
    enableOfflineQueue: true,
    maxRetriesPerRequest: null,
    retryStrategy: (times) => Math.min(30_000, 200 * 2 ** Math.min(times, 8)),
  });

  subscriber.on('error', (error) => {
    log.warn({ error }, 'realtime bridge subscriber error');
  });

  subscriber.on('message', (channel, payload) => {
    handleRealtimeBridgeMessage(channel, payload);
  });

  void subscriber
    .subscribe(
      REALTIME_CHANNELS.notifications,
      REALTIME_CHANNELS.data,
      REALTIME_CHANNELS.queries,
    )
    .then(() => {
      log.info({ channels: Object.values(REALTIME_CHANNELS) }, 'realtime bridge subscribed');
    })
    .catch((error) => {
      log.warn({ error }, 'failed to subscribe realtime bridge channels');
    });

  return async () => {
    bridgeStarted = false;
    const client = subscriber;
    subscriber = null;
    if (!client) return;
    try {
      await client.quit();
    } catch {
      client.disconnect();
    }
  };
}
