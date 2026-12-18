import { describe, expect, test } from 'bun:test';
import {
  coerceUserSettings,
  defaultUserSettings,
  flattenSettingsPatchToDottedPaths,
  mergeUserSettings,
  parseUserSettingsPatch,
} from './index';

describe('common/settings', () => {
  test('coerces missing or corrupt stored values back to defaults', () => {
    const coerced = coerceUserSettings({
      app: { temperatureUnit: 'rankine', sidebar: { recentDevicesLimit: 99 } },
      notifications: { inApp: 'yes' },
      assistant: { chatRetentionDays: -5, defaultVariant: 'bogus' },
    });

    expect(coerced.app.temperatureUnit).toBe('celsius');
    expect(coerced.app.sidebar.recentDevicesLimit).toBe(8);
    expect(coerced.notifications).toEqual(defaultUserSettings().notifications);
    expect(coerced.assistant.chatRetentionDays).toBe(0);
    expect(coerced.assistant.defaultVariant).toBe('standard');
  });

  test('validates patches across all three namespaces and rejects invalid fields', () => {
    const patch = parseUserSettingsPatch({
      app: { defaultTab: 'devices', temperatureUnit: 'fahrenheit', sidebar: { showRecentChats: false } },
      notifications: { push: false, types: { system: false } },
      assistant: { sendShortcut: 'shift-enter', chatRetentionDays: 30 },
    });

    expect(patch.app?.temperatureUnit).toBe('fahrenheit');
    expect(patch.app?.sidebar?.showRecentChats).toBe(false);
    expect(patch.notifications?.types?.system).toBe(false);
    expect(patch.assistant?.sendShortcut).toBe('shift-enter');

    expect(() => parseUserSettingsPatch({ unknown: {} })).toThrow('unknown settings namespace');
    expect(() => parseUserSettingsPatch({ notifications: { types: { login: false } } })).toThrow(
      'cannot be configured',
    );
    expect(() => parseUserSettingsPatch({ app: { sidebar: { recentChatsLimit: 0 } } })).toThrow(
      'between 1 and 8',
    );
    expect(() => parseUserSettingsPatch({ assistant: { allowedTools: ['a', 'a'] } })).toThrow(
      'duplicate allowed tool',
    );
  });

  test('flattens patches into atomic MongoDB dotted paths without recursing into arrays', () => {
    const patch = parseUserSettingsPatch({
      app: {
        temperatureUnit: 'kelvin',
        sidebar: { hiddenTabs: ['games', 'radio'], showRecentDevices: false },
      },
      notifications: { types: { assistant_task: false } },
      assistant: { allowedTools: ['devices.list'] },
    });

    expect(flattenSettingsPatchToDottedPaths(patch)).toEqual({
      'app.temperatureUnit': 'kelvin',
      'app.sidebar.hiddenTabs': ['games', 'radio'],
      'app.sidebar.showRecentDevices': false,
      'notifications.types.assistant_task': false,
      'assistant.allowedTools': ['devices.list'],
    });
  });

  test('merges patches without clobbering sibling keys', () => {
    const current = defaultUserSettings();
    const next = mergeUserSettings(current, {
      app: { temperatureUnit: 'fahrenheit', sidebar: { showRecentChats: false } },
      notifications: { types: { system: false } },
    });

    expect(next.app.defaultTab).toBe('overview');
    expect(next.app.temperatureUnit).toBe('fahrenheit');
    expect(next.app.sidebar.showRecentChats).toBe(false);
    expect(next.app.sidebar.showRecentDevices).toBe(true);
    expect(next.notifications.types.system).toBe(false);
    expect(next.notifications.inApp).toBe(true);
  });
});
