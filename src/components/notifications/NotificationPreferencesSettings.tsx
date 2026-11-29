import { useEffect, useState } from 'react';
import { IconBell, IconMail, IconSend, IconWorld } from '@tabler/icons-react';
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
import '../settings/SettingsPanel.css';
import './NotificationPreferencesSettings.css';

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

const NOTIFICATION_TYPE_DESCRIPTIONS: Record<NotificationType, string> = {
  login: 'New sign-ins to your account.',
  team_invite: 'Invites to join a team.',
  team: 'Changes to your team and members.',
  security: 'Important account security events.',
  punishment: 'Account restriction updates.',
  appeal: 'Appeal status changes.',
  subscription: 'Billing and subscription updates.',
  assistant_task: 'Iris task and assistant updates.',
  system: 'General system announcements.',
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
    return <p className="settings__empty" role="status">Loading preferences...</p>;
  }

  return (
    <div className="notification-preferences-settings">
      {error && <div className="settings__error" role="alert">{error}</div>}

      <div className="settings__options">
        <div className="settings__option">
          <span className="settings__option-icon"><IconBell size={18} strokeWidth={1.75} /></span>
          <div className="settings__option-text">
            <span className="settings__option-title">In-app notifications</span>
            <span className="settings__option-description">Show notifications inside Ayphr.</span>
          </div>
          <div className="settings__option-control">
            <Checkbox
              checked={preferences.inApp}
              disabled={isSaving}
              aria-label="In-app notifications"
              onChange={(event) => void save({ ...preferences, inApp: event.target.checked })}
            />
          </div>
        </div>

        <div className="settings__option">
          <span className="settings__option-icon"><IconMail size={18} strokeWidth={1.75} /></span>
          <div className="settings__option-text">
            <span className="settings__option-title">Email notifications</span>
            <span className="settings__option-description">Receive notification emails for enabled types.</span>
          </div>
          <div className="settings__option-control">
            <Checkbox
              checked={preferences.email}
              disabled={isSaving}
              aria-label="Email notifications"
              onChange={(event) => void save({ ...preferences, email: event.target.checked })}
            />
          </div>
        </div>

        <div className={`settings__option ${pushUnavailableReason ? 'settings__option--disabled' : ''}`}>
          <span className="settings__option-icon"><IconWorld size={18} strokeWidth={1.75} /></span>
          <div className="settings__option-text">
            <span className="settings__option-title">Browser push</span>
            <span className="settings__option-description">
              {pushUnavailableReason ?? (pushSubscribed
                ? 'This browser is subscribed. Notifications can arrive while the tab is closed.'
                : 'Receive notifications even while the tab is closed.')}
            </span>
          </div>
          <div className="settings__option-control">
            <Checkbox
              checked={preferences.push}
              disabled={Boolean(pushUnavailableReason) || isSaving}
              aria-label="Browser push"
              onChange={(event) => void handleTogglePush(event.target.checked)}
            />
          </div>
        </div>
      </div>

      {preferences.push && pushSubscribed && !pushUnavailableReason && (
        <div className="notification-preferences-settings__test">
          <Button variant="secondary" onClick={() => void handleSendTestPush()} isLoading={isTestingPush}>
            <IconSend size={16} />
            Send test push
          </Button>
          {testPushSent && <span className="notification-preferences-settings__hint" role="status">Test notification sent.</span>}
        </div>
      )}

      <h4 className="settings__section-title notification-preferences-settings__subheading">Notification types</h4>
      <p className="settings__section-description">Uncheck a type to mute it across all enabled channels.</p>

      <div className="settings__options">
        {NOTIFICATION_TYPES.map((type) => (
          <div className="settings__option" key={type}>
            <div className="settings__option-text">
              <span className="settings__option-title">{NOTIFICATION_TYPE_LABELS[type]}</span>
              <span className="settings__option-description">{NOTIFICATION_TYPE_DESCRIPTIONS[type]}</span>
            </div>
            <div className="settings__option-control">
              <Checkbox
                checked={preferences.types[type] ?? true}
                disabled={isSaving}
                aria-label={NOTIFICATION_TYPE_LABELS[type]}
                onChange={(event) => void save({
                  ...preferences,
                  types: { ...preferences.types, [type]: event.target.checked },
                })}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
