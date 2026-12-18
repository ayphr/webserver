export type TemperatureUnit = 'celsius' | 'fahrenheit' | 'kelvin';

export const TEMPERATURE_UNITS = ['celsius', 'fahrenheit', 'kelvin'] as const satisfies readonly TemperatureUnit[];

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

export type SidebarPrefsPatch = Partial<SidebarPrefs>;

export type AppSettings = {
  defaultTab: string;
  temperatureUnit: TemperatureUnit;
  sidebar: SidebarPrefs;
};

export type AppSettingsPatch = {
  defaultTab?: string;
  temperatureUnit?: TemperatureUnit;
  sidebar?: SidebarPrefsPatch;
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

export const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultTab: 'overview',
  temperatureUnit: 'celsius',
  sidebar: {
    ...DEFAULT_SIDEBAR_PREFS,
    tabOrder: [...DEFAULT_SIDEBAR_TAB_ORDER],
    hiddenTabs: [],
    recentOrder: [...DEFAULT_RECENT_WIDGET_ORDER],
  },
};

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

const mergeOrderedUnique = <T extends string>(saved: readonly T[], defaults: readonly T[]): T[] => [
  ...saved.filter((id, index) => saved.indexOf(id) === index),
  ...defaults.filter((id) => !saved.includes(id)),
];

const clampLimit = (value: unknown, fallback: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(8, Math.round(value)));
};

export const defaultAppSettings = (): AppSettings => ({
  defaultTab: DEFAULT_APP_SETTINGS.defaultTab,
  temperatureUnit: DEFAULT_APP_SETTINGS.temperatureUnit,
  sidebar: {
    ...DEFAULT_SIDEBAR_PREFS,
    tabOrder: [...DEFAULT_SIDEBAR_TAB_ORDER],
    hiddenTabs: [],
    recentOrder: [...DEFAULT_RECENT_WIDGET_ORDER],
  },
});

export const coerceSidebarPrefs = (value: unknown): SidebarPrefs => {
  if (!isRecord(value)) return defaultAppSettings().sidebar;

  const savedOrder = Array.isArray(value.tabOrder)
    ? value.tabOrder.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];
  const hiddenTabs = Array.isArray(value.hiddenTabs)
    ? Array.from(new Set(value.hiddenTabs.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)))
    : [];
  const savedRecentOrder = Array.isArray(value.recentOrder)
    ? value.recentOrder.filter((id): id is SidebarRecentWidgetId => id === 'devices' || id === 'chats')
    : [];

  return {
    tabOrder: mergeOrderedUnique(savedOrder, DEFAULT_SIDEBAR_TAB_ORDER),
    hiddenTabs,
    recentOrder: mergeOrderedUnique(savedRecentOrder, DEFAULT_RECENT_WIDGET_ORDER),
    showRecentActivity: typeof value.showRecentActivity === 'boolean' ? value.showRecentActivity : true,
    showRecentDevices: typeof value.showRecentDevices === 'boolean' ? value.showRecentDevices : true,
    recentDevicesLimit: clampLimit(value.recentDevicesLimit, DEFAULT_SIDEBAR_PREFS.recentDevicesLimit),
    showRecentChats: typeof value.showRecentChats === 'boolean' ? value.showRecentChats : true,
    recentChatsLimit: clampLimit(value.recentChatsLimit, DEFAULT_SIDEBAR_PREFS.recentChatsLimit),
  };
};

export const coerceAppSettings = (value: unknown): AppSettings => {
  if (!isRecord(value)) return defaultAppSettings();
  const defaultTab =
    typeof value.defaultTab === 'string' && value.defaultTab.trim().length > 0
      ? value.defaultTab.trim()
      : DEFAULT_APP_SETTINGS.defaultTab;
  const temperatureUnit =
    typeof value.temperatureUnit === 'string' &&
    (TEMPERATURE_UNITS as readonly string[]).includes(value.temperatureUnit)
      ? (value.temperatureUnit as TemperatureUnit)
      : DEFAULT_APP_SETTINGS.temperatureUnit;

  return {
    defaultTab,
    temperatureUnit,
    sidebar: coerceSidebarPrefs(value.sidebar),
  };
};

const parseStringArray = (value: unknown, label: string, maxLength = 32): string[] => {
  if (!Array.isArray(value) || value.length > maxLength) {
    throw new Error(`invalid ${label}`);
  }
  const items = value.map((item, index) => {
    if (typeof item !== 'string' || item.trim().length === 0 || item.length > 64) {
      throw new Error(`invalid ${label}[${index}]`);
    }
    return item.trim();
  });
  if (new Set(items).size !== items.length) {
    throw new Error(`duplicate ${label} entry`);
  }
  return items;
};

const parseSidebarPatch = (value: unknown): SidebarPrefsPatch => {
  if (!isRecord(value)) throw new Error('sidebar must be an object');
  assertOnlyKeys(
    value,
    [
      'tabOrder',
      'hiddenTabs',
      'recentOrder',
      'showRecentActivity',
      'showRecentDevices',
      'recentDevicesLimit',
      'showRecentChats',
      'recentChatsLimit',
    ],
    'sidebar',
  );

  const patch: SidebarPrefsPatch = {};
  if (value.tabOrder !== undefined) {
    patch.tabOrder = parseStringArray(value.tabOrder, 'sidebar.tabOrder');
  }
  if (value.hiddenTabs !== undefined) {
    patch.hiddenTabs = parseStringArray(value.hiddenTabs, 'sidebar.hiddenTabs');
  }
  if (value.recentOrder !== undefined) {
    const order = parseStringArray(value.recentOrder, 'sidebar.recentOrder', 4);
    for (const entry of order) {
      if (entry !== 'devices' && entry !== 'chats') {
        throw new Error(`invalid sidebar.recentOrder entry: ${entry}`);
      }
    }
    patch.recentOrder = order as SidebarRecentWidgetId[];
  }
  if (value.showRecentActivity !== undefined) {
    if (typeof value.showRecentActivity !== 'boolean') {
      throw new Error('sidebar.showRecentActivity must be a boolean');
    }
    patch.showRecentActivity = value.showRecentActivity;
  }
  if (value.showRecentDevices !== undefined) {
    if (typeof value.showRecentDevices !== 'boolean') {
      throw new Error('sidebar.showRecentDevices must be a boolean');
    }
    patch.showRecentDevices = value.showRecentDevices;
  }
  if (value.recentDevicesLimit !== undefined) {
    if (
      typeof value.recentDevicesLimit !== 'number' ||
      !Number.isInteger(value.recentDevicesLimit) ||
      value.recentDevicesLimit < 1 ||
      value.recentDevicesLimit > 8
    ) {
      throw new Error('sidebar.recentDevicesLimit must be an integer between 1 and 8');
    }
    patch.recentDevicesLimit = value.recentDevicesLimit;
  }
  if (value.showRecentChats !== undefined) {
    if (typeof value.showRecentChats !== 'boolean') {
      throw new Error('sidebar.showRecentChats must be a boolean');
    }
    patch.showRecentChats = value.showRecentChats;
  }
  if (value.recentChatsLimit !== undefined) {
    if (
      typeof value.recentChatsLimit !== 'number' ||
      !Number.isInteger(value.recentChatsLimit) ||
      value.recentChatsLimit < 1 ||
      value.recentChatsLimit > 8
    ) {
      throw new Error('sidebar.recentChatsLimit must be an integer between 1 and 8');
    }
    patch.recentChatsLimit = value.recentChatsLimit;
  }
  return patch;
};

export const parseAppSettingsPatch = (value: unknown): AppSettingsPatch => {
  if (!isRecord(value)) throw new Error('app settings must be an object');
  assertOnlyKeys(value, ['defaultTab', 'temperatureUnit', 'sidebar'], 'app settings');

  const patch: AppSettingsPatch = {};
  if (value.defaultTab !== undefined) {
    if (typeof value.defaultTab !== 'string' || value.defaultTab.trim().length === 0 || value.defaultTab.length > 64) {
      throw new Error('invalid defaultTab');
    }
    patch.defaultTab = value.defaultTab.trim();
  }
  if (value.temperatureUnit !== undefined) {
    if (
      typeof value.temperatureUnit !== 'string' ||
      !(TEMPERATURE_UNITS as readonly string[]).includes(value.temperatureUnit)
    ) {
      throw new Error('invalid temperatureUnit');
    }
    patch.temperatureUnit = value.temperatureUnit as TemperatureUnit;
  }
  if (value.sidebar !== undefined) {
    patch.sidebar = parseSidebarPatch(value.sidebar);
  }
  return patch;
};

export const mergeAppSettings = (current: AppSettings, patch: AppSettingsPatch): AppSettings => ({
  defaultTab: patch.defaultTab ?? current.defaultTab,
  temperatureUnit: patch.temperatureUnit ?? current.temperatureUnit,
  sidebar: patch.sidebar ? { ...current.sidebar, ...patch.sidebar } : current.sidebar,
});
