import type { DataUpdateScope, DataUpdatedEvent } from '@common';

type Listener = (event: DataUpdatedEvent) => void;

const listenersByUser = new Map<string, Set<Listener>>();
const listenersByScope = new Map<string, Set<Listener>>();

export const subscribeToDataUpdates = (
  userUuid: string,
  scopeUuid: string,
  listener: Listener,
) => {
  const userListeners = listenersByUser.get(userUuid) ?? new Set<Listener>();
  userListeners.add(listener);
  listenersByUser.set(userUuid, userListeners);

  const scopeListeners = listenersByScope.get(scopeUuid) ?? new Set<Listener>();
  scopeListeners.add(listener);
  listenersByScope.set(scopeUuid, scopeListeners);

  return () => {
    userListeners.delete(listener);
    if (userListeners.size === 0) listenersByUser.delete(userUuid);

    scopeListeners.delete(listener);
    if (scopeListeners.size === 0) listenersByScope.delete(scopeUuid);
  };
};

const buildEvent = (scope: DataUpdateScope, serial?: number): DataUpdatedEvent => ({
  type: 'data.updated',
  scope,
  ...(serial === undefined ? {} : { serial }),
});

export const publishDataUpdateToUser = (
  userUuid: string,
  scope: DataUpdateScope,
  serial?: number,
) => {
  const event = buildEvent(scope, serial);
  for (const listener of listenersByUser.get(userUuid) ?? []) listener(event);
};

export const publishDataUpdateToScope = (
  scopeUuid: string,
  scope: DataUpdateScope,
  serial?: number,
) => {
  const event = buildEvent(scope, serial);
  for (const listener of listenersByScope.get(scopeUuid) ?? []) listener(event);
};
