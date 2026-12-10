import { describe, expect, test } from 'bun:test';
import { buildSettingsSections, type SettingsSectionsParams } from './dashboardSettings';
import type { SettingsSection } from '../../lib/settings';

function params(overrides: Partial<SettingsSectionsParams> = {}): SettingsSectionsParams {
  return {
    user: null,
    credits: null,
    defaultTab: 'overview',
    effectiveDefaultTab: 'overview',
    setDefaultTabPref: () => {},
    sidebarPinned: true,
    setSidebarPinnedPref: () => {},
    festiveChanges: true,
    setFestiveChangesPref: () => {},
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

function findOption(sections: SettingsSection[], sectionId: string, optionId: string) {
  const section = sections.find((entry) => entry.id === sectionId);
  return section?.options.find((option) => option.id === optionId);
}

describe('festive changes setting', () => {
  test('lives in preferences and reflects the saved value', () => {
    const option = findOption(buildSettingsSections(params({ festiveChanges: true })), 'preferences', 'festive-changes');
    expect(option?.optionType).toBe('checkbox');
    expect(option?.title).toBe('Festive changes');
    expect(option?.optionType === 'checkbox' ? option.checked : null).toBe(true);
  });

  test('passes toggles to the preference setter', () => {
    const calls: boolean[] = [];
    const option = findOption(
      buildSettingsSections(params({ festiveChanges: true, setFestiveChangesPref: (checked) => calls.push(checked) })),
      'preferences',
      'festive-changes',
    );
    if (option?.optionType !== 'checkbox') throw new Error('festive changes option missing');
    option.onChange(false);
    expect(calls).toEqual([false]);
  });
});
