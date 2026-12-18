import {
  CONFIGURABLE_NOTIFICATION_TYPES,
  DEFAULT_NOTIFICATION_PREFERENCES,
  MANDATORY_NOTIFICATION_TYPES,
  type ConfigurableNotificationType,
  type NotificationPreferences,
  type NotificationPreferencesUpdate,
} from '../types/notification';

export const NOTIFICATION_CHANNELS = ['inApp', 'email', 'push'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

const CONFIGURABLE_NOTIFICATION_TYPE_SET = new Set<string>(CONFIGURABLE_NOTIFICATION_TYPES);
const MANDATORY_NOTIFICATION_TYPE_SET = new Set<string>(MANDATORY_NOTIFICATION_TYPES);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const assertOnlyKeys = (record: Record<string, unknown>, allowed: readonly string[], label: string) => {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(record)) {
    if (!allowedSet.has(key)) {
      throw new Error(`unknown ${label} field: ${key}`);
    }
  }
};

export const defaultNotificationSettings = (): NotificationPreferences => ({
  ...DEFAULT_NOTIFICATION_PREFERENCES,
  types: {},
});

export const coerceNotificationSettings = (value: unknown): NotificationPreferences => {
  if (!isRecord(value)) return defaultNotificationSettings();
  for (const channel of NOTIFICATION_CHANNELS) {
    if (typeof value[channel] !== 'boolean') return defaultNotificationSettings();
  }

  const types: Partial<Record<ConfigurableNotificationType, boolean>> = {};
  if (value.types !== undefined) {
    if (!isRecord(value.types)) return defaultNotificationSettings();
    for (const [type, enabled] of Object.entries(value.types)) {
      if (typeof enabled !== 'boolean') return defaultNotificationSettings();
      if (CONFIGURABLE_NOTIFICATION_TYPE_SET.has(type)) {
        types[type as ConfigurableNotificationType] = enabled;
      }
    }
  }

  return {
    inApp: value.inApp as boolean,
    email: value.email as boolean,
    push: value.push as boolean,
    types,
  };
};

export const parseNotificationSettingsPatch = (value: unknown): NotificationPreferencesUpdate => {
  if (!isRecord(value)) throw new Error('notification settings must be an object');
  assertOnlyKeys(value, [...NOTIFICATION_CHANNELS, 'types'], 'notification settings');

  const patch: NotificationPreferencesUpdate = {};
  for (const channel of NOTIFICATION_CHANNELS) {
    if (!(channel in value)) continue;
    const enabled = value[channel];
    if (typeof enabled !== 'boolean') throw new Error(`${channel} must be a boolean`);
    patch[channel] = enabled;
  }

  if ('types' in value) {
    const rawTypes = value.types;
    if (!isRecord(rawTypes)) throw new Error('types must be an object');
    const types: Partial<Record<ConfigurableNotificationType, boolean>> = {};
    for (const [type, enabled] of Object.entries(rawTypes)) {
      if (MANDATORY_NOTIFICATION_TYPE_SET.has(type)) {
        throw new Error(`notification type "${type}" cannot be configured`);
      }
      if (!CONFIGURABLE_NOTIFICATION_TYPE_SET.has(type)) {
        throw new Error(`unknown notification type "${type}"`);
      }
      if (typeof enabled !== 'boolean') throw new Error(`types.${type} must be a boolean`);
      types[type as ConfigurableNotificationType] = enabled;
    }
    patch.types = types;
  }

  return patch;
};

export const mergeNotificationSettings = (
  current: NotificationPreferences,
  patch: NotificationPreferencesUpdate,
): NotificationPreferences => ({
  inApp: patch.inApp ?? current.inApp,
  email: patch.email ?? current.email,
  push: patch.push ?? current.push,
  types: patch.types ? { ...current.types, ...patch.types } : { ...current.types },
});
