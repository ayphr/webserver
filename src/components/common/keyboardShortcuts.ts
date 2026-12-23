import type { AssistantSendShortcut } from '@common';

export type KeyboardShortcutCategory = 'General' | 'Navigation' | 'Assistant' | 'Queries';

export type KeyboardShortcut = {
  id: string;
  category: KeyboardShortcutCategory;
  label: string;
  description: string;
  keys: string[];
  sequence?: boolean;
  searchTerms?: string;
};

export const DASHBOARD_NAVIGATION_SHORTCUTS = [
  { id: 'overview', tab: 'overview', key: 'o', label: 'Go to overview', description: 'Open your dashboard overview.' },
  { id: 'devices', tab: 'devices', key: 'd', label: 'Go to devices', description: 'View and manage connected devices.' },
  { id: 'queries', tab: 'queries', key: 'q', label: 'Go to queries', description: 'Write and run a device query.' },
  { id: 'locations', tab: 'locations', key: 'l', label: 'Go to locations', description: 'View your device locations.' },
  { id: 'modelling', tab: 'modelling', key: 'm', label: 'Go to modelling', description: 'Run forecasts and compare scenarios.' },
  { id: 'automations', tab: 'automations', key: 'u', label: 'Go to automations', description: 'Manage alerts and schedules.' },
  { id: 'assistant', tab: 'assistant', key: 'a', label: 'Go to Iris assistant', description: 'Open your assistant conversations.' },
  { id: 'notifications', tab: 'notifications', key: 'n', label: 'Go to notifications', description: 'Review recent notifications.' },
  { id: 'credits', tab: 'credits', key: 'c', label: 'Go to credits', description: 'Review credits and your plan.' },
  { id: 'profile', tab: 'profile', key: 'p', label: 'Go to profile', description: 'View your account profile.' },
  { id: 'settings', tab: 'settings', key: 's', label: 'Go to settings', description: 'Open your account settings.' },
] as const;

export function getKeyboardShortcuts(
  isMac: boolean,
  sendShortcut: AssistantSendShortcut,
): KeyboardShortcut[] {
  const modifier = isMac ? '⌘' : 'Ctrl';
  const modifierSearch = 'command cmd meta control ctrl';
  const sendKeys = sendShortcut === 'enter' ? ['Enter'] : ['Shift', 'Enter'];
  const newlineKeys = sendShortcut === 'enter' ? ['Shift', 'Enter'] : ['Enter'];

  return [
    {
      id: 'search',
      category: 'General',
      label: 'Search the dashboard',
      description: 'Find pages, devices, chats, and actions.',
      keys: [modifier, 'K'],
      searchTerms: modifierSearch,
    },
    {
      id: 'shortcuts',
      category: 'General',
      label: 'Show keyboard shortcuts',
      description: 'Open this searchable shortcut guide.',
      keys: ['?'],
      searchTerms: 'question mark shift slash',
    },
    ...DASHBOARD_NAVIGATION_SHORTCUTS.map((shortcut) => ({
      id: `navigate-${shortcut.id}`,
      category: 'Navigation' as const,
      label: shortcut.label,
      description: shortcut.description,
      keys: ['G', shortcut.key.toUpperCase()],
      sequence: true,
    })),
    {
      id: 'assistant-send',
      category: 'Assistant',
      label: 'Send assistant message',
      description: 'Send from the assistant composer.',
      keys: sendKeys,
      searchTerms: 'message compose',
    },
    {
      id: 'assistant-newline',
      category: 'Assistant',
      label: 'Insert a new line',
      description: 'Add a line without sending the message.',
      keys: newlineKeys,
      searchTerms: 'message compose',
    },
    {
      id: 'assistant-queue',
      category: 'Assistant',
      label: 'Queue an assistant message',
      description: 'Add a message to the assistant queue.',
      keys: [modifier, 'Enter'],
      searchTerms: `${modifierSearch} message compose`,
    },
    {
      id: 'query-run',
      category: 'Queries',
      label: 'Run query',
      description: 'Run the query in the editor.',
      keys: [modifier, 'Enter'],
      searchTerms: `${modifierSearch} editor execute`,
    },
    {
      id: 'dialog-close',
      category: 'General',
      label: 'Close a dialog',
      description: 'Dismiss the open dialog or menu.',
      keys: ['Esc'],
      searchTerms: 'escape dismiss',
    },
  ];
}

export function filterKeyboardShortcuts(
  shortcuts: KeyboardShortcut[],
  query: string,
): KeyboardShortcut[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return shortcuts;

  return shortcuts.filter((shortcut) =>
    [
      shortcut.label,
      shortcut.description,
      shortcut.category,
      shortcut.keys.join(' '),
      shortcut.keys.join(''),
      shortcut.searchTerms ?? '',
    ]
      .join(' ')
      .toLocaleLowerCase()
      .includes(normalizedQuery),
  );
}
