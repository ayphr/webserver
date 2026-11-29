import { useEffect, useState } from 'react';
import { IconAlertCircle, IconSend } from '@tabler/icons-react';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_TYPES,
  type NotificationPreferences,
  type NotificationType,
} from '@common';
import { api } from '../../lib/api';
import {
  disablePush,
  enablePush,
  getPushPermissionState,
  isPushSubscribed,
  isPushSupported,
} from '../../lib/push';
import { Button, Checkbox } from '../common';
import './NotificationsPanel.css';

const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  login: 'Logins',
  team_invite: 'Team invites',
  team: 'Team updates',
  security: 'Security alerts',
  punishment: 'Punishments',
  appeal: 'Appeals',
  subscription: 'Subscriptions & billing',
  assistant_task: 'Iris',
  system: 'System messages',
};

export function NotificationPreferencesSettings() {
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [publicKey, setPublicKey] = useState<string | null | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [isTestingPush, setIsTestingPush] = useState(false);
  const [testPushSent, setTestPushSent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [savedPreferences, key, subscribed] = await Promise.all([
          api.notifications.getPreferences(),
          api.notifications.getPushPublicKey(),
          isPushSubscribed(),
        ]);
        if (cancelled) return;
        setPreferences(savedPreferences);
        setPublicKey(key);
        setPushSubscribed(subscribed);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load notification preferences');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const pushUnavailableReason = (() => {
    if (publicKey === undefined) return 'Checking browser push availability...';
    if (!isPushSupported()) {
      return 'Browser push needs HTTPS (or localhost) and a browser with Push API support.';
    }
    if (getPushPermissionState() === 'denied') {
      return 'Browser notifications are blocked. Allow them in your browser settings to enable push.';
    }
    if (!publicKey) return 'Browser push is not configured on the server.';
    return null;
  })();

  const save = async (next: NotificationPreferences) => {
    setIsSaving(true);
    setError(null);
    try {
      const saved = await api.notifications.updatePreferences(next);
      setPreferences(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save notification preferences');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTogglePush = async (enabled: boolean) => {
    setError(null);
    setTestPushSent(false);
    if (!publicKey || pushUnavailableReason) {
      setError(pushUnavailableReason ?? 'Browser push is not available.');
      return;
    }
    const previous = preferences;
    const next = { ...preferences, push: enabled };
    setPreferences(next);
    try {
      if (enabled) {
        await enablePush(publicKey);
        setPushSubscribed(true);
      } else {
        await disablePush();
        setPushSubscribed(false);
      }
      await save(next);
    } catch (err) {
      setPreferences(previous);
      setError(err instanceof Error ? err.message : 'Failed to update browser push.');
    }
  };

  const handleSendTestPush = async () => {
    setError(null);
    setTestPushSent(false);
    setIsTestingPush(true);
    try {
      await api.notifications.sendTestPush();
      setTestPushSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send test notification');
    } finally {
      setIsTestingPush(false);
    }
  };

  if (isLoading) {
    return <p className="notifications-panel__status" role="status">Loading preferences...</p>;
  }

  return (
    <div className="notification-preferences">
      {error && (
        <div className="notifications-panel__error" role="alert">
          <IconAlertCircle aria-hidden="true" size={18} strokeWidth={1.75} />
          <span>{error}</span>
        </div>
      )}

      <section className="notification-preferences__section">
        <h3>Delivery channels</h3>
        <Checkbox
          label="In-app notifications"
          checked={preferences.inApp}
          disabled={isSaving}
          onChange={(event) => void save({ ...preferences, inApp: event.target.checked })}
        />
        <Checkbox
          label="Email notifications"
          checked={preferences.email}
          disabled={isSaving}
          onChange={(event) => void save({ ...preferences, email: event.target.checked })}
        />
        <div className="notification-preferences__push">
          <Checkbox
            label="Browser push"
            checked={preferences.push}
            disabled={Boolean(pushUnavailableReason) || isSaving}
            onChange={(event) => void handleTogglePush(event.target.checked)}
          />
          <p className="notification-preferences__hint">
            {pushUnavailableReason ?? (pushSubscribed
              ? 'This browser is subscribed. Notifications can arrive while the tab is closed.'
              : 'Turn this on to receive notifications even while the tab is closed.')}
          </p>
        </div>
      </section>

      <section className="notification-preferences__section">
        <h3>Notification types</h3>
        <p className="notification-preferences__hint">
          Uncheck a type to mute it across all enabled channels.
        </p>
        <div className="notification-preferences__types">
          {NOTIFICATION_TYPES.map((type) => (
            <Checkbox
              key={type}
              label={NOTIFICATION_TYPE_LABELS[type]}
              checked={preferences.types[type] ?? true}
              disabled={isSaving}
              onChange={(event) => void save({
                ...preferences,
                types: { ...preferences.types, [type]: event.target.checked },
              })}
            />
          ))}
        </div>
      </section>

      {preferences.push && pushSubscribed && !pushUnavailableReason && (
        <div className="notification-preferences__test">
          <Button
            variant="secondary"
            onClick={() => void handleSendTestPush()}
            isLoading={isTestingPush}
          >
            <IconSend size={16} />
            Send test push
          </Button>
          {testPushSent && <span className="notification-preferences__hint" role="status">Test notification sent.</span>}
        </div>
      )}
    </div>
  );
}
