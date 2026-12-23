import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';

export const DEFAULT_SIDEBAR_TAB_ORDER = [
  'overview',
  'devices',
  'modelling',
  'queries',
  'locations',
  'assistant',
  'team',
  'automations',
  'users',
  'appeals',
  'games',
  'radio',
] as const;

export type SidebarRecentWidgetId = 'devices' | 'chats';

export const DEFAULT_RECENT_WIDGET_ORDER: readonly SidebarRecentWidgetId[] = ['devices', 'chats'];

export type SidebarPrefs = {
  tabOrder: string[];
  hiddenTabs: string[];
  recentOrder: SidebarRecentWidgetId[];
  showRecentActivity: boolean;
  showRecentDevices: boolean;
  recentDevicesLimit: number;
  showRecentChats: boolean;
  recentChatsLimit: number;
};

export const DEFAULT_SIDEBAR_PREFS: SidebarPrefs = {
  tabOrder: [...DEFAULT_SIDEBAR_TAB_ORDER],
  hiddenTabs: [],
  recentOrder: [...DEFAULT_RECENT_WIDGET_ORDER],
  showRecentActivity: true,
  showRecentDevices: true,
  recentDevicesLimit: 4,
  showRecentChats: true,
  recentChatsLimit: 2,
};

function clampLimit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(8, Math.round(value)));
}

export function loadSidebarPrefs(): SidebarPrefs {
  const saved = readJson<Partial<SidebarPrefs>>(STORAGE_KEYS.sidebarPrefs, 'local');
  if (!saved || typeof saved !== 'object') return DEFAULT_SIDEBAR_PREFS;

  const savedOrder = Array.isArray(saved.tabOrder)
    ? saved.tabOrder
        .filter((id): id is string => typeof id === 'string')
        .map((id) => (id === 'integrations' ? 'automations' : id))
    : [];
  const mergedOrder = [
    ...savedOrder.filter((id, index) => savedOrder.indexOf(id) === index),
    ...DEFAULT_SIDEBAR_TAB_ORDER.filter((id) => !savedOrder.includes(id)),
  ];

  const hiddenTabs = Array.isArray(saved.hiddenTabs)
    ? saved.hiddenTabs
        .filter((id): id is string => typeof id === 'string')
        .map((id) => (id === 'integrations' ? 'automations' : id))
        .filter((id, index, list) => list.indexOf(id) === index)
    : [];

  const savedRecentOrder = Array.isArray(saved.recentOrder)
    ? saved.recentOrder.filter((id): id is SidebarRecentWidgetId => id === 'devices' || id === 'chats')
    : [];
  const recentOrder: SidebarRecentWidgetId[] = [
    ...savedRecentOrder.filter((id, index) => savedRecentOrder.indexOf(id) === index),
    ...DEFAULT_RECENT_WIDGET_ORDER.filter((id) => !savedRecentOrder.includes(id)),
  ];

  return {
    tabOrder: mergedOrder,
    hiddenTabs,
    recentOrder,
    showRecentActivity: typeof saved.showRecentActivity === 'boolean' ? saved.showRecentActivity : true,
    showRecentDevices: typeof saved.showRecentDevices === 'boolean' ? saved.showRecentDevices : true,
    recentDevicesLimit: clampLimit(saved.recentDevicesLimit, DEFAULT_SIDEBAR_PREFS.recentDevicesLimit),
    showRecentChats: typeof saved.showRecentChats === 'boolean' ? saved.showRecentChats : true,
    recentChatsLimit: clampLimit(saved.recentChatsLimit, DEFAULT_SIDEBAR_PREFS.recentChatsLimit),
  };
}

export function saveSidebarPrefs(prefs: SidebarPrefs): void {
  writeJson(STORAGE_KEYS.sidebarPrefs, prefs, 'local');
}
