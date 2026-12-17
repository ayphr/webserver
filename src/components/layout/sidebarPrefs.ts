import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';

export const DEFAULT_SIDEBAR_TAB_ORDER = [
  'overview',
  'devices',
  'queries',
  'locations',
  'assistant',
  'team',
  'integrations',
  'users',
  'appeals',
  'games',
  'radio',
] as const;

export type SidebarPrefs = {
  tabOrder: string[];
  hiddenTabs: string[];
  showRecentActivity: boolean;
  showRecentDevices: boolean;
  recentDevicesLimit: number;
  showRecentChats: boolean;
  recentChatsLimit: number;
};

export const DEFAULT_SIDEBAR_PREFS: SidebarPrefs = {
  tabOrder: [...DEFAULT_SIDEBAR_TAB_ORDER],
  hiddenTabs: [],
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
    ? saved.tabOrder.filter((id): id is string => typeof id === 'string')
    : [];
  const mergedOrder = [
    ...savedOrder.filter((id, index) => savedOrder.indexOf(id) === index),
    ...DEFAULT_SIDEBAR_TAB_ORDER.filter((id) => !savedOrder.includes(id)),
  ];

  const hiddenTabs = Array.isArray(saved.hiddenTabs)
    ? saved.hiddenTabs.filter((id): id is string => typeof id === 'string')
    : [];

  return {
    tabOrder: mergedOrder,
    hiddenTabs,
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
