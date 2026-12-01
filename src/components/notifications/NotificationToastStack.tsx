import { useEffect } from 'react';
import { IconX } from '@tabler/icons-react';
import type { RealtimeNotification } from '@common';
import './NotificationToastStack.css';

type NotificationToastStackProps = {
  notifications: RealtimeNotification[];
  onDismiss: (id: string) => void;
  onOpen: (notification: RealtimeNotification) => void;
};

const NotificationToast = ({
  notification,
  onDismiss,
  onOpen,
}: {
  notification: RealtimeNotification;
  onDismiss: (id: string) => void;
  onOpen: (notification: RealtimeNotification) => void;
}) => {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(notification.id), 8000);
    return () => window.clearTimeout(timer);
  }, [notification.id, onDismiss]);

  return (
    <article className="notification-toast">
      <button
        type="button"
        className="notification-toast__content"
        onClick={() => onOpen(notification)}
      >
        <strong>{notification.title}</strong>
        <span>{notification.message}</span>
      </button>
      <button
        type="button"
        className="notification-toast__dismiss"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(notification.id)}
      >
        <IconX aria-hidden="true" size={14} strokeWidth={2} />
      </button>
    </article>
  );
};

export const NotificationToastStack = ({
  notifications,
  onDismiss,
  onOpen,
}: NotificationToastStackProps) => (
  <div className="notification-toast-stack" aria-label="New notifications" aria-live="polite">
    {notifications.map((notification) => (
      <NotificationToast
        key={notification.id}
        notification={notification}
        onDismiss={onDismiss}
        onOpen={onOpen}
      />
    ))}
  </div>
);
