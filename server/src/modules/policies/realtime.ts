import type { PolicyPublishedEvent } from '@common';

type Listener = (event: PolicyPublishedEvent) => void;

const listeners = new Set<Listener>();

export const subscribeToPolicyUpdates = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const publishPolicyUpdate = (event: PolicyPublishedEvent) => {
  for (const listener of listeners) listener(event);
};
