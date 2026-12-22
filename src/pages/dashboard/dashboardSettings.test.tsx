import { describe, expect, test } from 'bun:test';
import { buildSettingsSections, type SettingsSectionsParams } from './dashboardSettings';

function params(overrides: Partial<SettingsSectionsParams> = {}): SettingsSectionsParams {
  return {
    user: null,
    credits: null,
    defaultTab: 'overview',
    effectiveDefaultTab: 'overview',
    setDefaultTabPref: () => {},
    temperatureUnit: 'celsius',
    setTemperatureUnitPref: () => {},
    seasonalTouchesEnabled: false,
    setSeasonalTouchesPref: () => {},
    assistantVariant: 'standard',
    setAssistantVariantPref: () => {},
    availableAssistantVariants: ['standard'],
    assistantSendShortcut: 'enter',
    setAssistantSendShortcutPref: () => {},
    chatRetentionDays: 0,
    setChatRetentionDaysPref: () => {},
    piiRedactionEnabled: true,
    setPiiRedactionPref: () => {},
    isStaff: false,
    isTeamMember: false,
    now: Date.now(),
    navigate: (() => {}) as unknown as SettingsSectionsParams['navigate'],
    setIsSessionsOpen: () => {},
    setIsPasskeysOpen: () => {},
    setIsChangePasswordOpen: () => {},
    setIsChangeEmailOpen: () => {},
    setIsChangeUsernameOpen: () => {},
    ...overrides,
  };
}

describe('dashboard settings', () => {
  test('omits removed sidebar/festive preference toggles', () => {
    const sections = buildSettingsSections(params());
    const preferences = sections.find((entry) => entry.id === 'preferences');
    expect(preferences?.options.some((option) => option.id === 'festive-changes')).toBe(false);
    expect(preferences?.options.some((option) => option.id === 'sidebar-pinned')).toBe(false);
  });
});
