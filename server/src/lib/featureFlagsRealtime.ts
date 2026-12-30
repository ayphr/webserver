import type { FeatureFlagsUpdatedEvent } from '@common';

type Listener = (event: FeatureFlagsUpdatedEvent) => void;

const listeners = new Set<Listener>();

export const subscribeToFeatureFlagUpdates = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const publishFeatureFlagsUpdate = (event: FeatureFlagsUpdatedEvent) => {
  for (const listener of listeners) listener(event);
};
