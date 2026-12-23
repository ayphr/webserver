/**
 * Canonical dashboard URLs. The dashboard keeps its tab state in the pathname
 * instead of `?tab=`, so deep links can address a device, a device section and
 * even a specific alert form.
 */

export const DASHBOARD_TABS = [
  'overview',
  'devices',
  'modelling',
  'queries',
  'locations',
  'games',
  'radio',
  'assistant',
  'profile',
  'settings',
  'notifications',
  'credits',
  'users',
  'team',
  'automations',
  'integrations',
  'appeal',
  'appeals',
  'controls',
] as const;

export type DashboardTab = (typeof DASHBOARD_TABS)[number];

export const DEVICE_DETAIL_TABS = ['graphs', 'forecasts', 'alerts', 'tokens', 'logs', 'settings'] as const;
export type DeviceDetailTab = (typeof DEVICE_DETAIL_TABS)[number];

export const TEAM_SECTIONS = ['members', 'usage', 'audit', 'settings'] as const;
export type TeamSection = (typeof TEAM_SECTIONS)[number];

export const AUTOMATIONS_SECTIONS = ['rules', 'integrations', 'activity'] as const;
export type AutomationsSection = (typeof AUTOMATIONS_SECTIONS)[number];

export const LOCATION_DETAIL_TABS = ['overview', 'devices', 'settings'] as const;
export type LocationDetailTab = (typeof LOCATION_DETAIL_TABS)[number];

export const GAMES = ['memory', 'minesweeper'] as const;
export type GameId = (typeof GAMES)[number];

export const STAFF_USER_TABS = ['overview', 'teams', 'usage', 'actions'] as const;
export type StaffUserTab = (typeof STAFF_USER_TABS)[number];

export type AlertRouteAction = 'new' | 'edit';

export type DeviceRouteState = {
  /** Devices are identified by their numeric serial; the URL segment acts as their id. */
  serial: number;
  detailTab?: DeviceDetailTab;
  alertId?: string;
  alertAction?: AlertRouteAction;
};

export type LocationRouteState = {
  /** Locations use their UUID as the canonical URL segment. */
  id: string;
  detailTab?: LocationDetailTab;
};

export type AssistantRouteState = {
  /** Assistant chats are addressed by their persisted id, or a built-in view. */
  chatId?: string;
  view?: 'memories' | 'automations';
};

export type StaffUserRouteState = {
  uuid: string;
  tab?: StaffUserTab;
};

export type DashboardTarget = {
  tab: DashboardTab;
  device?: DeviceRouteState;
  location?: LocationRouteState;
  assistant?: AssistantRouteState;
  /** Whether the profile form is open (only meaningful for the profile tab). */
  profileEdit?: boolean;
  /** Selected game (only meaningful for the games tab). */
  game?: GameId;
  /** User inspected by staff (only meaningful for the users tab). */
  staffUser?: StaffUserRouteState;
  /** Settings section id or team section id, depending on `tab`. */
  section?: string;
};

export type ParsedDashboardRoute = DashboardTarget & {
  canonicalPath: string;
  /** False for unknown paths, which callers can normalize to the canonical path. */
  valid: boolean;
};

const TAB_SET: ReadonlySet<string> = new Set(DASHBOARD_TABS);
const DETAIL_TAB_SET: ReadonlySet<string> = new Set(DEVICE_DETAIL_TABS);
const TEAM_SECTION_SET: ReadonlySet<string> = new Set(TEAM_SECTIONS);
const AUTOMATIONS_SECTION_SET: ReadonlySet<string> = new Set(AUTOMATIONS_SECTIONS);
const LOCATION_DETAIL_TAB_SET: ReadonlySet<string> = new Set(LOCATION_DETAIL_TABS);
const GAME_SET: ReadonlySet<string> = new Set(GAMES);
const STAFF_USER_TAB_SET: ReadonlySet<string> = new Set(STAFF_USER_TABS);

/** Legacy query-string tabs and internal aliases mapped to canonical sections. */
const LEGACY_TAB_PATHS: Record<string, string> = {
  'account-settings': '/dashboard/settings',
  'team-audit': '/dashboard/team/audit',
  subscription: '/dashboard/credits',
  integrations: '/dashboard/automations/integrations',
};

export function tabToPath(tab: string): string {
  if (tab === 'account-settings') return LEGACY_TAB_PATHS[tab]!;
  if (tab === 'team-audit') return LEGACY_TAB_PATHS[tab]!;
  if (tab === 'subscription') return LEGACY_TAB_PATHS[tab]!;
  return TAB_SET.has(tab) ? `/dashboard/${tab}` : '/dashboard';
}

export function dashboardPath(target: DashboardTarget): string {
  if (target.tab === 'devices' && target.device) {
    const { serial, detailTab, alertId, alertAction } = target.device;
    let path = `/dashboard/devices/${serial}`;
    if (detailTab && detailTab !== 'graphs') {
      path += `/${detailTab}`;
      if (detailTab === 'alerts') {
        if (alertAction === 'new') {
          path += '/new';
        } else if (alertId) {
          path += `/${encodeURIComponent(alertId)}/edit`;
        }
      }
    }
    return path;
  }

  if (target.tab === 'locations' && target.location) {
    const { id, detailTab } = target.location;
    const base = `/dashboard/locations/${encodeURIComponent(id)}`;
    // Overview is the default section, so it keeps the shorter canonical URL.
    return detailTab && detailTab !== 'overview' ? `${base}/${detailTab}` : base;
  }

  if (target.tab === 'assistant' && target.assistant) {
    if (target.assistant.view === 'memories') return '/dashboard/assistant/memories';
    if (target.assistant.view === 'automations') return '/dashboard/assistant/automations';
    if (target.assistant.chatId) {
      return `/dashboard/assistant/chat/${encodeURIComponent(target.assistant.chatId)}`;
    }
  }

  if (target.tab === 'profile' && target.profileEdit) {
    return '/dashboard/profile/edit';
  }

  if (target.tab === 'games' && target.game) {
    return `/dashboard/games/${target.game}`;
  }

  if (target.tab === 'users' && target.staffUser) {
    const base = `/dashboard/users/${encodeURIComponent(target.staffUser.uuid)}`;
    const tab = target.staffUser.tab;
    return tab && tab !== 'overview' ? `${base}/${tab}` : base;
  }

  if (target.tab === 'settings' && target.section) {
    return `/dashboard/settings/${encodeURIComponent(target.section)}`;
  }

  if (target.tab === 'team' && target.section) {
    return `/dashboard/team/${encodeURIComponent(target.section)}`;
  }

  if (target.tab === 'automations' && target.section && target.section !== 'rules') {
    return `/dashboard/automations/${encodeURIComponent(target.section)}`;
  }

  return tabToPath(target.tab);
}

function invalid(target: DashboardTarget, canonicalPath: string): ParsedDashboardRoute {
  return { ...target, canonicalPath, valid: false };
}

function parseDeviceParts(parts: string[]): ParsedDashboardRoute {
  const rawSerial = parts[1];
  const serial = rawSerial === undefined ? Number.NaN : Number(rawSerial);

  if (!Number.isSafeInteger(serial) || serial <= 0) {
    return invalid({ tab: 'devices' }, '/dashboard/devices');
  }

  const base: DeviceRouteState = { serial };
  const detail = parts[2];
  if (detail === undefined) {
    return { tab: 'devices', device: base, canonicalPath: dashboardPath({ tab: 'devices', device: base }), valid: true };
  }
  if (!DETAIL_TAB_SET.has(detail)) {
    return invalid({ tab: 'devices', device: base }, dashboardPath({ tab: 'devices', device: base }));
  }

  const device: DeviceRouteState = { serial, detailTab: detail as DeviceDetailTab };

  if (detail === 'alerts') {
    const alertPart = parts[3];
    if (alertPart === undefined) {
      return { tab: 'devices', device, canonicalPath: dashboardPath({ tab: 'devices', device }), valid: true };
    }
    if (alertPart === 'new' && parts.length === 4) {
      device.alertAction = 'new';
      return { tab: 'devices', device, canonicalPath: dashboardPath({ tab: 'devices', device }), valid: true };
    }
    const action = parts[4];
    if (parts.length <= 5 && (!action || action === 'edit')) {
      device.alertId = alertPart;
      device.alertAction = 'edit';
      return { tab: 'devices', device, canonicalPath: dashboardPath({ tab: 'devices', device }), valid: true };
    }
  } else if (parts.length === 3) {
    return { tab: 'devices', device, canonicalPath: dashboardPath({ tab: 'devices', device }), valid: true };
  }

  return invalid(
    { tab: 'devices', device: base },
    dashboardPath({ tab: 'devices', device: base }),
  );
}

function parseLocationParts(parts: string[]): ParsedDashboardRoute {
  const rawId = parts[1];
  if (!rawId) {
    // The plain locations tab remains a valid canonical route.
    return { tab: 'locations', canonicalPath: '/dashboard/locations', valid: parts.length === 1 };
  }

  let id: string;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    return invalid({ tab: 'locations' }, '/dashboard/locations');
  }
  if (!id) {
    return invalid({ tab: 'locations' }, '/dashboard/locations');
  }

  const base: LocationRouteState = { id };
  const baseTarget: DashboardTarget = { tab: 'locations', location: base };
  const canonicalBase = dashboardPath(baseTarget);
  const detail = parts[2];

  if (detail === undefined) {
    return { ...baseTarget, canonicalPath: canonicalBase, valid: true };
  }
  if (!LOCATION_DETAIL_TAB_SET.has(detail) || parts.length !== 3) {
    return invalid(baseTarget, canonicalBase);
  }

  const location: LocationRouteState = { id, detailTab: detail as LocationDetailTab };
  const target: DashboardTarget = { tab: 'locations', location };
  return { ...target, canonicalPath: dashboardPath(target), valid: true };
}

function parseAssistantParts(parts: string[]): ParsedDashboardRoute {
  if (parts.length === 1) {
    return { tab: 'assistant', canonicalPath: '/dashboard/assistant', valid: true };
  }
  if (parts[1] === 'memories' && parts.length === 2) {
    const target: DashboardTarget = { tab: 'assistant', assistant: { view: 'memories' } };
    return { ...target, canonicalPath: dashboardPath(target), valid: true };
  }
  if (parts[1] === 'automations' && parts.length === 2) {
    return invalid({ tab: 'automations' }, '/dashboard/automations');
  }
  if (parts[1] !== 'chat' || parts.length !== 3) {
    return invalid({ tab: 'assistant' }, '/dashboard/assistant');
  }

  let chatId: string;
  try {
    chatId = decodeURIComponent(parts[2]!);
  } catch {
    return invalid({ tab: 'assistant' }, '/dashboard/assistant');
  }
  if (!chatId) {
    return invalid({ tab: 'assistant' }, '/dashboard/assistant');
  }

  const target: DashboardTarget = { tab: 'assistant', assistant: { chatId } };
  return { ...target, canonicalPath: dashboardPath(target), valid: true };
}

function parseProfileParts(parts: string[]): ParsedDashboardRoute {
  if (parts.length === 1) {
    return { tab: 'profile', canonicalPath: '/dashboard/profile', valid: true };
  }
  if (parts.length === 2 && parts[1] === 'edit') {
    const target: DashboardTarget = { tab: 'profile', profileEdit: true };
    return { ...target, canonicalPath: dashboardPath(target), valid: true };
  }
  return invalid({ tab: 'profile' }, '/dashboard/profile');
}

function parseGamesParts(parts: string[]): ParsedDashboardRoute {
  if (parts.length === 1) {
    return { tab: 'games', canonicalPath: '/dashboard/games', valid: true };
  }
  const game = parts[1]!;
  if (parts.length === 2 && GAME_SET.has(game)) {
    const target: DashboardTarget = { tab: 'games', game: game as GameId };
    return { ...target, canonicalPath: dashboardPath(target), valid: true };
  }
  return invalid({ tab: 'games' }, '/dashboard/games');
}

function parseStaffUserParts(parts: string[]): ParsedDashboardRoute {
  const rawUuid = parts[1];
  if (!rawUuid) {
    return { tab: 'users', canonicalPath: '/dashboard/users', valid: parts.length === 1 };
  }

  let uuid: string;
  try {
    uuid = decodeURIComponent(rawUuid);
  } catch {
    return invalid({ tab: 'users' }, '/dashboard/users');
  }
  if (!uuid) return invalid({ tab: 'users' }, '/dashboard/users');

  const base = `/dashboard/users/${encodeURIComponent(uuid)}`;
  const tab = parts[2];
  if (parts.length > 3 || (tab && !STAFF_USER_TAB_SET.has(tab))) {
    return invalid({ tab: 'users', staffUser: { uuid } }, base);
  }

  const staffUser: StaffUserRouteState = {
    uuid,
    ...(tab && tab !== 'overview' ? { tab: tab as StaffUserTab } : {}),
  };
  const target: DashboardTarget = { tab: 'users', staffUser };
  return { ...target, canonicalPath: dashboardPath(target), valid: true };
}

/** Parses both canonical dashboard paths and legacy `?tab=` links. */
export function parseDashboardPath(pathname: string, legacyTab?: string | null): ParsedDashboardRoute {
  const path = pathname.replace(/\/+$/, '') || '/dashboard';
  const parts = path.startsWith('/dashboard')
    ? path.slice('/dashboard'.length).split('/').filter(Boolean)
    : [];

  if (parts.length === 0) {
    if (!legacyTab) {
      return { tab: 'overview', canonicalPath: '/dashboard', valid: true };
    }
    const canonicalPath = LEGACY_TAB_PATHS[legacyTab] ?? dashboardPath({
      tab: TAB_SET.has(legacyTab) ? (legacyTab as DashboardTab) : 'overview',
    });
    const tab = LEGACY_TAB_PATHS[legacyTab]
      ? parseDashboardPath(canonicalPath).tab
      : (TAB_SET.has(legacyTab) ? (legacyTab as DashboardTab) : 'overview');
    return { tab, canonicalPath, valid: canonicalPath === '/dashboard' };
  }

  const head = parts[0]!;

  if (head === 'devices') return parseDeviceParts(parts);

  if (head === 'locations') return parseLocationParts(parts);

  if (head === 'assistant') return parseAssistantParts(parts);

  if (head === 'profile') return parseProfileParts(parts);

  if (head === 'games') return parseGamesParts(parts);

  if (head === 'users') return parseStaffUserParts(parts);

  if (head === 'settings') {
    const section = parts[1];
    const target: DashboardTarget = { tab: 'settings', ...(section ? { section } : {}) };
    return { ...target, canonicalPath: dashboardPath(target), valid: parts.length <= 2 };
  }

  if (head === 'team') {
    const section = parts[1];
    if (section && !TEAM_SECTION_SET.has(section)) {
      return invalid({ tab: 'team' }, '/dashboard/team');
    }
    const target: DashboardTarget = { tab: 'team', ...(section ? { section: section as TeamSection } : {}) };
    return { ...target, canonicalPath: dashboardPath(target), valid: parts.length <= 2 };
  }

  if (head === 'automations') {
    const section = parts[1];
    if (section && !AUTOMATIONS_SECTION_SET.has(section)) {
      return invalid({ tab: 'automations' }, '/dashboard/automations');
    }
    const target: DashboardTarget = {
      tab: 'automations',
      ...(section && section !== 'rules' ? { section: section as AutomationsSection } : {}),
    };
    return { ...target, canonicalPath: dashboardPath(target), valid: parts.length <= 2 };
  }

  if (LEGACY_TAB_PATHS[head]) {
    const parsed = parseDashboardPath(LEGACY_TAB_PATHS[head]!);
    return { ...parsed, valid: false };
  }

  if (TAB_SET.has(head) && parts.length === 1) {
    const tab = head as DashboardTab;
    return { tab, canonicalPath: `/dashboard/${tab}`, valid: true };
  }

  return invalid({ tab: 'overview' }, '/dashboard');
}
