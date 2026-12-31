import { describe, expect, test } from 'bun:test';
import type { DataUpdatedEvent, RealtimeNotification } from '@common';
import { subscribeToDataUpdates } from './dataRealtime';
import { subscribeToNotifications } from './notificationRealtime';
import {
  handleRealtimeBridgeMessage,
  REALTIME_CHANNELS,
  subscribeToQueryCompletion,
  type QueryCompletionBridgeMessage,
} from './realtimeBridge';

describe('realtimeBridge', () => {
  test('fans out notification messages to local subscribers', () => {
    const received: RealtimeNotification[] = [];
    const unsubscribe = subscribeToNotifications('user-1', (event) => {
      received.push(event);
    });

    try {
      const ok = handleRealtimeBridgeMessage(
        REALTIME_CHANNELS.notifications,
        JSON.stringify({
          kind: 'notification',
          userUuid: 'user-1',
          notification: {
            id: 'n-1',
            type: 'alert',
            title: 'Device offline',
            message: 'Sensor stopped reporting',
            createdAt: '2026-12-31T00:00:00.000Z',
          },
        }),
      );
      expect(ok).toBe(true);
      expect(received.length).toBe(1);
      expect(received[0]?.id).toBe('n-1');
    } finally {
      unsubscribe();
    }
  });

  test('fans out data update messages to user subscribers', () => {
    const received: DataUpdatedEvent[] = [];
    const unsubscribe = subscribeToDataUpdates('user-2', 'scope-2', (event) => {
      received.push(event);
    });

    try {
      const ok = handleRealtimeBridgeMessage(
        REALTIME_CHANNELS.data,
        JSON.stringify({
          kind: 'data.user',
          userUuid: 'user-2',
          scope: 'automations',
        }),
      );
      expect(ok).toBe(true);
      expect(received).toEqual([{ type: 'data.updated', scope: 'automations' }]);
    } finally {
      unsubscribe();
    }
  });

  test('delivers query completion events to listeners', () => {
    const received: QueryCompletionBridgeMessage[] = [];
    const unsubscribe = subscribeToQueryCompletion('q-123', (event) => {
      received.push(event);
    });

    try {
      const ok = handleRealtimeBridgeMessage(
        REALTIME_CHANNELS.queries,
        JSON.stringify({
          kind: 'query.completed',
          queryId: 'q-123',
          userUuid: 'user-3',
          status: 'ok',
          rowCount: 42,
          completedAt: '2026-12-31T00:00:00.000Z',
        }),
      );
      expect(ok).toBe(true);
      expect(received.length).toBe(1);
      expect(received[0]?.rowCount).toBe(42);
    } finally {
      unsubscribe();
    }
  });

  test('ignores malformed JSON safely', () => {
    expect(handleRealtimeBridgeMessage(REALTIME_CHANNELS.data, '{not json')).toBe(false);
  });
});
