import type { SystemControlsUpdatedEvent } from '@common';

type Listener = (event: SystemControlsUpdatedEvent) => void;

const listeners = new Set<Listener>();

export const subscribeToSystemControlUpdates = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const publishSystemControlsUpdate = (event: SystemControlsUpdatedEvent) => {
  for (const listener of listeners) listener(event);
};
