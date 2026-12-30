import type {
  AssistantStreamClientMessage,
  AssistantStreamServerMessage,
} from './assistant';
import type { FeatureFlagsUpdatedEvent } from './featureFlagApi';

/**
 * Single WebSocket endpoint used for all authenticated realtime traffic:
 * notifications, policy updates, feature flag changes, data invalidations,
 * and Iris streaming.
 */
export const REALTIME_STREAM_PATH = '/ws/realtime';

export const DATA_UPDATE_SCOPES = [
  'devices',
  'device_data',
  'device_logs',
  'locations',
  'credits',
  'alerts',
  'integrations',
  'automations',
  'queries',
  'session_revoked',
] as const;

export type DataUpdateScope = (typeof DATA_UPDATE_SCOPES)[number];

export type DataUpdatedEvent = {
  type: 'data.updated';
  scope: DataUpdateScope;
  serial?: number;
};

export type RealtimeClientMessage = AssistantStreamClientMessage;
export type RealtimeServerMessage =
  | AssistantStreamServerMessage
  | DataUpdatedEvent
  | FeatureFlagsUpdatedEvent;
