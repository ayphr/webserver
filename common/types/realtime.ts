import type {
  AssistantStreamClientMessage,
  AssistantStreamServerMessage,
} from './assistant';

/**
 * Single WebSocket endpoint used for all authenticated realtime traffic:
 * notifications, policy updates, staff system control changes, and Iris streaming.
 */
export const REALTIME_STREAM_PATH = '/ws/realtime';

export type RealtimeClientMessage = AssistantStreamClientMessage;
export type RealtimeServerMessage = AssistantStreamServerMessage;
