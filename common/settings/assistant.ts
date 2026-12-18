import {
  ASSISTANT_NOTIFICATION_LEVELS,
  ASSISTANT_PERMISSION_LEVELS,
  ASSISTANT_VARIANTS,
  DEFAULT_ASSISTANT_PREFERENCES,
  type AssistantNotificationLevel,
  type AssistantPermissionLevel,
  type AssistantPreferences,
  type AssistantVariant,
} from '../types/assistant';

const MAX_ALLOWED_TOOLS = 200;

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

export const defaultAssistantSettings = (): AssistantPreferences => ({
  ...DEFAULT_ASSISTANT_PREFERENCES,
  allowedTools: [],
});

export const coerceAssistantSettings = (value: unknown): AssistantPreferences => {
  if (!isRecord(value)) return defaultAssistantSettings();

  const defaultVariant =
    typeof value.defaultVariant === 'string' &&
    (ASSISTANT_VARIANTS as readonly string[]).includes(value.defaultVariant)
      ? (value.defaultVariant as AssistantVariant)
      : DEFAULT_ASSISTANT_PREFERENCES.defaultVariant;

  const sendShortcut =
    value.sendShortcut === 'enter' || value.sendShortcut === 'shift-enter'
      ? value.sendShortcut
      : DEFAULT_ASSISTANT_PREFERENCES.sendShortcut;

  const permissionLevel =
    typeof value.permissionLevel === 'string' &&
    (ASSISTANT_PERMISSION_LEVELS as readonly string[]).includes(value.permissionLevel)
      ? (value.permissionLevel as AssistantPermissionLevel)
      : DEFAULT_ASSISTANT_PREFERENCES.permissionLevel;

  const notificationLevel =
    typeof value.notificationLevel === 'string' &&
    (ASSISTANT_NOTIFICATION_LEVELS as readonly string[]).includes(value.notificationLevel)
      ? (value.notificationLevel as AssistantNotificationLevel)
      : DEFAULT_ASSISTANT_PREFERENCES.notificationLevel;

  const allowedTools = Array.isArray(value.allowedTools)
    ? Array.from(new Set(value.allowedTools.filter((tool): tool is string => typeof tool === 'string' && tool.trim().length > 0)))
    : [];

  const chatRetentionDays =
    typeof value.chatRetentionDays === 'number' &&
    Number.isInteger(value.chatRetentionDays) &&
    value.chatRetentionDays >= 0 &&
    value.chatRetentionDays <= 3650
      ? value.chatRetentionDays
      : (DEFAULT_ASSISTANT_PREFERENCES.chatRetentionDays ?? 0);

  const piiRedactionEnabled =
    typeof value.piiRedactionEnabled === 'boolean'
      ? value.piiRedactionEnabled
      : (DEFAULT_ASSISTANT_PREFERENCES.piiRedactionEnabled ?? true);

  return {
    defaultVariant,
    sendShortcut,
    permissionLevel,
    notificationLevel,
    allowedTools,
    chatRetentionDays,
    piiRedactionEnabled,
  };
};

export const parseAssistantSettingsPatch = (value: unknown): Partial<AssistantPreferences> => {
  if (!isRecord(value)) throw new Error('assistant settings must be an object');
  assertOnlyKeys(
    value,
    [
      'defaultVariant',
      'sendShortcut',
      'permissionLevel',
      'notificationLevel',
      'allowedTools',
      'chatRetentionDays',
      'piiRedactionEnabled',
    ],
    'assistant settings',
  );

  const patch: Partial<AssistantPreferences> = {};
  if (value.defaultVariant !== undefined) {
    if (
      typeof value.defaultVariant !== 'string' ||
      !(ASSISTANT_VARIANTS as readonly string[]).includes(value.defaultVariant)
    ) {
      throw new Error('invalid defaultVariant');
    }
    patch.defaultVariant = value.defaultVariant as AssistantVariant;
  }
  if (value.sendShortcut !== undefined) {
    if (value.sendShortcut !== 'enter' && value.sendShortcut !== 'shift-enter') {
      throw new Error('invalid sendShortcut');
    }
    patch.sendShortcut = value.sendShortcut;
  }
  if (value.permissionLevel !== undefined) {
    if (
      typeof value.permissionLevel !== 'string' ||
      !(ASSISTANT_PERMISSION_LEVELS as readonly string[]).includes(value.permissionLevel)
    ) {
      throw new Error('invalid permissionLevel');
    }
    patch.permissionLevel = value.permissionLevel as AssistantPermissionLevel;
  }
  if (value.notificationLevel !== undefined) {
    if (
      typeof value.notificationLevel !== 'string' ||
      !(ASSISTANT_NOTIFICATION_LEVELS as readonly string[]).includes(value.notificationLevel)
    ) {
      throw new Error('invalid notificationLevel');
    }
    patch.notificationLevel = value.notificationLevel as AssistantNotificationLevel;
  }
  if (value.allowedTools !== undefined) {
    if (!Array.isArray(value.allowedTools) || value.allowedTools.length > MAX_ALLOWED_TOOLS) {
      throw new Error('invalid allowedTools');
    }
    const allowedTools = value.allowedTools.map((tool, index) => {
      if (typeof tool !== 'string' || tool.trim().length === 0 || tool.length > 128) {
        throw new Error(`invalid allowedTools[${index}]`);
      }
      return tool.trim();
    });
    if (new Set(allowedTools).size !== allowedTools.length) {
      throw new Error('duplicate allowed tool');
    }
    patch.allowedTools = allowedTools;
  }
  if (value.chatRetentionDays !== undefined) {
    if (
      typeof value.chatRetentionDays !== 'number' ||
      !Number.isInteger(value.chatRetentionDays) ||
      value.chatRetentionDays < 0 ||
      value.chatRetentionDays > 3650
    ) {
      throw new Error('invalid chatRetentionDays');
    }
    patch.chatRetentionDays = value.chatRetentionDays;
  }
  if (value.piiRedactionEnabled !== undefined) {
    if (typeof value.piiRedactionEnabled !== 'boolean') {
      throw new Error('invalid piiRedactionEnabled');
    }
    patch.piiRedactionEnabled = value.piiRedactionEnabled;
  }

  return patch;
};

export const mergeAssistantSettings = (
  current: AssistantPreferences,
  patch: Partial<AssistantPreferences>,
): AssistantPreferences => ({
  ...current,
  ...patch,
});
