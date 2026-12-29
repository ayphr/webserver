import {
  IconBan,
  IconBell,
  IconBolt,
  IconChartDots3,
  IconClipboardList,
  IconCoin,
  IconDatabase,
  IconLayoutGrid,
  IconLifebuoy,
  IconMapPin,
  IconMessage,
  IconPlaceholder,
  IconPlugConnected,
  IconSettings,
  IconShieldLock,
  IconSparkle2,
  IconTerminal2,
  IconTicket,
  IconUser,
  IconUsers,
  IconUsersGroup,
} from '@tabler/icons-react';

export type SidebarTabItem = {
  id: string;
  name: string;
};

export const BASE_SIDEBAR_TABS: SidebarTabItem[] = [
  { id: 'overview', name: 'Overview' },
  { id: 'devices', name: 'Devices' },
  { id: 'modelling', name: 'Modelling' },
  { id: 'queries', name: 'Queries' },
  { id: 'locations', name: 'Locations' },
  { id: 'assistant', name: 'Iris' },
  { id: 'automations', name: 'Automations' },
];

export const ACCOUNT_NAV_TABS: SidebarTabItem[] = [
  { id: 'profile', name: 'Profile' },
  { id: 'settings', name: 'Settings' },
  { id: 'notifications', name: 'Notifications' },
  { id: 'credits', name: 'Credits' },
  { id: 'support', name: 'Support' },
];

export const STAFF_SIDEBAR_TABS: SidebarTabItem[] = [
  { id: 'users', name: 'Users' },
  { id: 'appeals', name: 'Appeals' },
  { id: 'tickets', name: 'Tickets' },
  { id: 'controls', name: 'Controls' },
];

export function getAvailableSidebarTabs(options: {
  isTeamMember: boolean;
  canUseAlertsAndWebhooks: boolean;
  isStaff: boolean;
}): SidebarTabItem[] {
  const teamTabs: SidebarTabItem[] = options.isTeamMember
    ? [{ id: 'team', name: 'Team' }]
    : [];
  return [
    ...BASE_SIDEBAR_TABS,
    ...teamTabs,
    ...(options.isStaff ? STAFF_SIDEBAR_TABS : []),
  ];
}

export function sidebarIconFor(id: string) {
  switch (id) {
    case 'assistant':
      return <IconSparkle2 size={16} strokeWidth={1.5} />;
    case 'automations':
      return <IconBolt size={16} strokeWidth={1.5} />;
    case 'overview':
      return <IconLayoutGrid size={16} strokeWidth={1.5} />;
    case 'devices':
      return <IconDatabase size={16} strokeWidth={1.5} />;
    case 'modelling':
      return <IconChartDots3 size={16} strokeWidth={1.5} />;
    case 'queries':
      return <IconTerminal2 size={16} strokeWidth={1.5} />;
    case 'locations':
      return <IconMapPin size={16} strokeWidth={1.5} />;
    case 'users':
      return <IconUsers size={16} strokeWidth={1.5} />;
    case 'appeals':
      return <IconMessage size={16} strokeWidth={1.5} />;
    case 'controls':
      return <IconShieldLock size={16} strokeWidth={1.5} />;
    case 'team':
      return <IconUsersGroup size={16} strokeWidth={1.5} />;
    case 'team-audit':
      return <IconClipboardList size={16} strokeWidth={1.5} />;
    case 'integrations':
      return <IconPlugConnected size={16} strokeWidth={1.5} />;
    case 'suspension':
      return <IconBan size={16} strokeWidth={1.5} />;
    case 'appeal':
      return <IconMessage size={16} strokeWidth={1.5} />;
    case 'profile':
      return <IconUser size={16} strokeWidth={1.5} />;
    case 'settings':
      return <IconSettings size={16} strokeWidth={1.5} />;
    case 'notifications':
      return <IconBell size={16} strokeWidth={1.5} />;
    case 'credits':
      return <IconCoin size={16} strokeWidth={1.5} />;
    case 'support':
      return <IconLifebuoy size={16} strokeWidth={1.5} />;
    case 'tickets':
      return <IconTicket size={16} strokeWidth={1.5} />;
    default:
      return <IconPlaceholder size={16} strokeWidth={1.5} />;
  }
}
