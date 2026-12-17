import type { PolicyPublishedEvent } from '@common';
import { policiesEventsTotal } from './metrics';

type Listener = (event: PolicyPublishedEvent) => void;

const listeners = new Set<Listener>();

export const subscribeToPolicyUpdates = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const publishPolicyUpdate = (event: PolicyPublishedEvent) => {
  policiesEventsTotal.labels('realtime_push').inc(listeners.size);
  for (const listener of listeners) listener(event);
};
