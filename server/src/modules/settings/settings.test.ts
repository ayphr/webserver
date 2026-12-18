import { describe, expect, test } from 'bun:test';
import { buildUserSettingsPatchUpdate } from './repository';

describe('modules/settings', () => {
  test('builds atomic dotted $set paths with non-conflicting $setOnInsert', () => {
    const now = new Date('2026-12-18T00:00:00.000Z');
    const update = buildUserSettingsPatchUpdate(
      'user-1',
      {
        app: {
          defaultTab: 'devices',
          temperatureUnit: 'fahrenheit',
          sidebar: { showRecentChats: false },
        },
        assistant: { sendShortcut: 'shift-enter' },
        notifications: { types: { system: false } },
      },
      now,
    );

    expect(update.$set).toEqual({
      'app.defaultTab': 'devices',
      'app.temperatureUnit': 'fahrenheit',
      'app.sidebar.showRecentChats': false,
      'assistant.sendShortcut': 'shift-enter',
      'notifications.types.system': false,
      updatedAt: now,
    });
    expect(update.$setOnInsert).toEqual({
      userUuid: 'user-1',
      createdAt: now,
    });
  });
});
