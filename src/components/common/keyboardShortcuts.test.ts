import { describe, expect, it } from 'bun:test';
import { filterKeyboardShortcuts, getKeyboardShortcuts } from './keyboardShortcuts';

describe('keyboard shortcuts', () => {
  it('lists the supported dashboard destinations and context actions', () => {
    const shortcuts = getKeyboardShortcuts(true, 'enter');

    expect(shortcuts.filter((shortcut) => shortcut.category === 'Navigation')).toHaveLength(11);
    expect(shortcuts.find((shortcut) => shortcut.id === 'search')?.keys).toEqual(['⌘', 'K']);
    expect(shortcuts.find((shortcut) => shortcut.id === 'assistant-queue')?.keys).toEqual(['⌘', 'Enter']);
  });

  it('filters by action, category, and shortcut keys', () => {
    const shortcuts = getKeyboardShortcuts(false, 'shift-enter');

    expect(filterKeyboardShortcuts(shortcuts, 'go to devices').map((shortcut) => shortcut.id)).toEqual([
      'navigate-devices',
    ]);
    expect(filterKeyboardShortcuts(shortcuts, 'devices').map((shortcut) => shortcut.id)).toContain('search');
    expect(filterKeyboardShortcuts(shortcuts, 'Ctrl Enter').map((shortcut) => shortcut.id)).toEqual([
      'assistant-queue',
      'query-run',
    ]);
    expect(filterKeyboardShortcuts(shortcuts, 'no match')).toEqual([]);
  });
});
