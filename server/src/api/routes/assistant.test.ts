import { describe, expect, it } from 'bun:test';
import { parseAssistantSettingsPatch as parsePreferencesPatch } from '@common';

describe('assistant CRUD preferences validation', () => {
  it('accepts valid preference patches', () => {
    const patch = parsePreferencesPatch({
      defaultVariant: 'ultra',
      sendShortcut: 'shift-enter',
      permissionLevel: 'sometimes-ask',
      notificationLevel: 'never',
      allowedTools: ['devices.list', 'locations.list'],
      chatRetentionDays: 30,
      piiRedactionEnabled: false,
    });

    expect(patch).toEqual({
      defaultVariant: 'ultra',
      sendShortcut: 'shift-enter',
      permissionLevel: 'sometimes-ask',
      notificationLevel: 'never',
      allowedTools: ['devices.list', 'locations.list'],
      chatRetentionDays: 30,
      piiRedactionEnabled: false,
    });
  });

  it('rejects duplicate allowedTools or out-of-range retention days', () => {
    expect(() =>
      parsePreferencesPatch({ allowedTools: ['devices.list', 'devices.list'] }),
    ).toThrow('duplicate allowed tool');

    expect(() =>
      parsePreferencesPatch({ chatRetentionDays: -1 }),
    ).toThrow('invalid chatRetentionDays');

    expect(() =>
      parsePreferencesPatch({ chatRetentionDays: 4000 }),
    ).toThrow('invalid chatRetentionDays');
  });

  it('rejects unknown variants or permission levels', () => {
    expect(() => parsePreferencesPatch({ defaultVariant: 'unknown-variant' })).toThrow('invalid defaultVariant');
    expect(() => parsePreferencesPatch({ permissionLevel: 'root' })).toThrow('invalid permissionLevel');
  });
});
