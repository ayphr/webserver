import { describe, expect, it } from 'bun:test';
import { publishRealtimeNotification, subscribeToNotifications } from './notificationRealtime';

describe('notification realtime delivery', () => {
  it('delivers only to subscribed users and stops after unsubscribe', () => {
    const received: string[] = [];
    const unsubscribe = subscribeToNotifications('user-1', (notification) =>
      received.push(notification.id),
    );
    subscribeToNotifications('user-2', (notification) => received.push(`other:${notification.id}`));

    const notification = {
      id: 'notification-1',
      type: 'system' as const,
      title: 'Update',
      message: 'A new update is available.',
      createdAt: new Date(0).toISOString(),
    };

    publishRealtimeNotification(notification, 'user-1');
    unsubscribe();
    publishRealtimeNotification({ ...notification, id: 'notification-2' }, 'user-1');

    expect(received).toEqual(['notification-1']);
  });
});
