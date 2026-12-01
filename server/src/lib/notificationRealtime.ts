import type { RealtimeNotification } from '@common';

type Listener = (notification: RealtimeNotification) => void;

const listenersByUser = new Map<string, Set<Listener>>();

export const subscribeToNotifications = (userUuid: string, listener: Listener) => {
  const listeners = listenersByUser.get(userUuid) ?? new Set<Listener>();
  listeners.add(listener);
  listenersByUser.set(userUuid, listeners);

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) listenersByUser.delete(userUuid);
  };
};

export const publishRealtimeNotification = (notification: RealtimeNotification, userUuid: string) => {
  for (const listener of listenersByUser.get(userUuid) ?? []) listener(notification);
};
