import type { AssistantPreferences } from '../types/assistant';
import type { NotificationPreferences, NotificationPreferencesUpdate } from '../types/notification';
import {
  coerceAppSettings,
  defaultAppSettings,
  mergeAppSettings,
  parseAppSettingsPatch,
  type AppSettings,
  type AppSettingsPatch,
} from './app';
import {
  coerceAssistantSettings,
  defaultAssistantSettings,
  mergeAssistantSettings,
  parseAssistantSettingsPatch,
} from './assistant';
import {
  coerceNotificationSettings,
  defaultNotificationSettings,
  mergeNotificationSettings,
  parseNotificationSettingsPatch,
} from './notifications';

export * from './app';
export * from './assistant';
export * from './notifications';

export const SETTINGS_NAMESPACES = ['app', 'notifications', 'assistant'] as const;
export type SettingsNamespace = (typeof SETTINGS_NAMESPACES)[number];

export type UserSettings = {
  app: AppSettings;
  notifications: NotificationPreferences;
  assistant: AssistantPreferences;
};

export type UserSettingsPatch = {
  app?: AppSettingsPatch;
  notifications?: NotificationPreferencesUpdate;
  assistant?: Partial<AssistantPreferences>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const isSettingsNamespace = (value: string): value is SettingsNamespace =>
  (SETTINGS_NAMESPACES as readonly string[]).includes(value);

export const defaultUserSettings = (): UserSettings => ({
  app: defaultAppSettings(),
  notifications: defaultNotificationSettings(),
  assistant: defaultAssistantSettings(),
});

export const coerceUserSettings = (value: unknown): UserSettings => {
  if (!isRecord(value)) return defaultUserSettings();
  return {
    app: coerceAppSettings(value.app),
    notifications: coerceNotificationSettings(value.notifications),
    assistant: coerceAssistantSettings(value.assistant),
  };
};

export const parseNamespaceSettingsPatch = <K extends SettingsNamespace>(
  namespace: K,
  value: unknown,
): NonNullable<UserSettingsPatch[K]> => {
  switch (namespace) {
    case 'app':
      return parseAppSettingsPatch(value) as NonNullable<UserSettingsPatch[K]>;
    case 'notifications':
      return parseNotificationSettingsPatch(value) as NonNullable<UserSettingsPatch[K]>;
    case 'assistant':
      return parseAssistantSettingsPatch(value) as NonNullable<UserSettingsPatch[K]>;
  }
};

export const parseUserSettingsPatch = (value: unknown): UserSettingsPatch => {
  if (!isRecord(value)) throw new Error('settings patch must be an object');
  const allowed = new Set<string>(SETTINGS_NAMESPACES);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw new Error(`unknown settings namespace: ${key}`);
    }
  }

  const patch: UserSettingsPatch = {};
  if (value.app !== undefined) patch.app = parseAppSettingsPatch(value.app);
  if (value.notifications !== undefined) {
    patch.notifications = parseNotificationSettingsPatch(value.notifications);
  }
  if (value.assistant !== undefined) patch.assistant = parseAssistantSettingsPatch(value.assistant);
  return patch;
};

export const mergeUserSettings = (current: UserSettings, patch: UserSettingsPatch): UserSettings => ({
  app: patch.app ? mergeAppSettings(current.app, patch.app) : current.app,
  notifications: patch.notifications
    ? mergeNotificationSettings(current.notifications, patch.notifications)
    : current.notifications,
  assistant: patch.assistant
    ? mergeAssistantSettings(current.assistant, patch.assistant)
    : current.assistant,
});

/**
 * Flatten a validated UserSettingsPatch into MongoDB dotted `$set` paths so
 * partial updates never clobber sibling keys or trigger `$set`/`$setOnInsert`
 * conflicts. Arrays are treated as atomic leaf values.
 */
export const flattenSettingsPatchToDottedPaths = (
  patch: UserSettingsPatch,
): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  const walk = (prefix: string, node: Record<string, unknown>) => {
    for (const [key, val] of Object.entries(node)) {
      if (val === undefined) continue;
      const path = `${prefix}.${key}`;
      if (isRecord(val)) {
        walk(path, val);
      } else {
        out[path] = val;
      }
    }
  };
  for (const ns of SETTINGS_NAMESPACES) {
    const section = patch[ns];
    if (section && isRecord(section)) {
      walk(ns, section);
    }
  }
  return out;
};
