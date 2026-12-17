import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import './Sidebar.css';
import logo from '../../assets/logo.svg';
import {
  IconLayoutGrid,
  IconSettings,
  IconUser,
  IconDatabase,
  IconMapPin,
  IconPlaceholder,
  IconBan,
  IconUsers,
  IconUsersGroup,
  IconClipboardList,
  IconLogout,
  IconDeviceGamepad2,
  IconCoin,
  IconMessage,
  IconSparkle2,
  IconBell,
  IconPlugConnected,
  IconRadio,
  IconTerminal2,
  IconKeyboard,
  IconChevronDown,
  IconArrowsExchange,
  IconSearch,
  IconLayoutSidebar,
  IconX,
} from '@tabler/icons-react';
import { UsernameDisplay } from '../common';
import { ConfirmDialog } from '../common/Dialog';

import { useQuery } from '@tanstack/react-query';
import { useDismiss } from '../../hooks/useDismiss';
import { isStoredAccountExpired, type StoredAccount } from '../../lib/accounts';
import { api } from '../../lib/api';
import { isDeviceOnline } from '../../lib/deviceActivity';
import { toDate } from '../../lib/date';
import { formatCompactCount } from '../../lib/format';
import { useTemperatureUnit } from '../../context';
import { queryKeys } from '../../lib/query/keys';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useLocationsMine } from '../../lib/query/hooks/useLocations';
import { useTeamMembers } from '../../lib/query/hooks/useTeams';
import { formatCredits } from '../../lib/credits';
import type { BadgeId, CreditBalance } from '@common/types';
import { preloadDashboardTab } from '../../lib/query/prefetch';
import { loadSidebarPrefs, saveSidebarPrefs, type SidebarPrefs } from './sidebarPrefs';
import { SidebarCustomiseModal } from './SidebarCustomiseModal';

type Tab = { id: string; name: string };

const tabs: Tab[] = [
  { id: 'overview', name: 'Overview' },
  { id: 'devices', name: 'Devices' },
  { id: 'queries', name: 'Queries' },
  { id: 'locations', name: 'Locations' },
  { id: 'games', name: 'Games' },
  { id: 'radio', name: 'Radio' },
  { id: 'assistant', name: 'Iris' },
];

const accountNavTabs: Tab[] = [
  { id: 'profile', name: 'Profile' },
  { id: 'settings', name: 'Settings' },
  { id: 'notifications', name: 'Notifications' },
  { id: 'credits', name: 'Credits' },
];

const staffTabs: Tab[] = [
  { id: 'users', name: 'Users' },
  { id: 'appeals', name: 'Appeals' },
];

const iconFor = (id: string) => {
  switch (id) {
    case 'assistant':
      return <IconSparkle2 size={16} strokeWidth={1.5} />;
    case 'overview':
      return <IconLayoutGrid size={16} strokeWidth={1.5} />;
    case 'devices':
      return <IconDatabase size={16} strokeWidth={1.5} />;
    case 'queries':
      return <IconTerminal2 size={16} strokeWidth={1.5} />;
    case 'locations':
      return <IconMapPin size={16} strokeWidth={1.5} />;
    case 'games':
      return <IconDeviceGamepad2 size={16} strokeWidth={1.5} />;
    case 'radio':
      return <IconRadio size={16} strokeWidth={1.5} />;
    case 'users':
      return <IconUsers size={16} strokeWidth={1.5} />;
    case 'appeals':
      return <IconMessage size={16} strokeWidth={1.5} />;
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
    default:
      return <IconPlaceholder size={16} strokeWidth={1.5} />;
  }
};

type SearchResultItem = {
  id: string;
  label: string;
  group: 'Pages' | 'Devices' | 'Locations' | 'Chats';
  meta?: string;
  icon: React.ReactNode;
  onSelect: () => void;
};

type Props = {
  activeTab: string;
  onChange: (id: string) => void;
  username?: string;
  email?: string;
  badges?: BadgeId[];
  country?: string | null;
  avatarUrl?: string;
  isSuspended?: boolean;
  isStaff?: boolean;
  isTeamMember?: boolean;
  teamId?: string | null;
  canUseAlertsAndWebhooks?: boolean;
  credits?: CreditBalance | null;
  accounts?: StoredAccount[];
  activeToken?: string | null;
  onSwitchAccount?: (token: string) => void;
  onLogoutAccount?: (token: string) => void;
  unreadNotifications?: number;
  pinned?: boolean;
  onTogglePinned?: () => void;
  searchFocusToken?: number;
  onRequestExpand?: () => void;
  onOpenKeyboardShortcuts?: () => void;
  onOpenDevice?: (serial: number) => void;
  onOpenChat?: (id: string) => void;
  onOpenLocation?: (id: string) => void;
  chats?: Array<{ id: string; title: string; updatedAt: number }>;
};

const DOT_PALETTE = ['#4ade80', '#60a5fa', '#f59e0b', '#f472b6', '#a78bfa'];

export const Sidebar: React.FC<Props> = ({
  activeTab,
  onChange,
  username = 'unknown',
  badges = [],
  country,
  avatarUrl,
  isSuspended = false,
  isStaff = false,
  isTeamMember = false,
  teamId = null,
  canUseAlertsAndWebhooks = false,
  credits = null,
  accounts = [],
  activeToken = null,
  onSwitchAccount,
  onLogoutAccount,
  unreadNotifications = 0,
  pinned = false,
  onTogglePinned,
  searchFocusToken = 0,
  onRequestExpand,
  onOpenKeyboardShortcuts,
  onOpenDevice,
  onOpenChat,
  onOpenLocation,
  chats = [],
}) => {
  const teamTabs: Tab[] = isTeamMember
    ? [
        { id: 'team', name: 'Team' },
        ...(canUseAlertsAndWebhooks ? [{ id: 'integrations', name: 'Integrations' }] : []),
      ]
    : [];

  const [sidebarPrefs, setSidebarPrefs] = useState<SidebarPrefs>(loadSidebarPrefs);
  const [isCustomiseOpen, setIsCustomiseOpen] = useState(false);

  const updateSidebarPrefs = (next: SidebarPrefs) => {
    setSidebarPrefs(next);
    saveSidebarPrefs(next);
  };

  const allTabs = [...tabs, ...teamTabs, ...(isStaff ? staffTabs : [])];
  const availablePrimaryTabs = sidebarPrefs.tabOrder
    .map((id) => allTabs.find((tab) => tab.id === id))
    .filter((tab): tab is Tab => Boolean(tab));
  const primaryTabs = availablePrimaryTabs.filter((tab) => !sidebarPrefs.hiddenTabs.includes(tab.id));

  const { format: formatTemp } = useTemperatureUnit();
  const devicesQuery = useDevicesMine();
  const locationsQuery = useLocationsMine();
  const teamMembersQuery = useTeamMembers(isTeamMember && teamId ? teamId : undefined);
  const integrationsQuery = useQuery({
    queryKey: queryKeys.integrationsMine(),
    queryFn: () => api.integrations.listMine(),
    enabled: isTeamMember && canUseAlertsAndWebhooks,
  });
  const staffSummaryQuery = useQuery({
    queryKey: queryKeys.staffSummary(),
    queryFn: () => api.staff.summary(),
    enabled: isStaff,
  });
  const staffAppealsQuery = useQuery({
    queryKey: queryKeys.staffAppeals(),
    queryFn: () => api.staff.appeals.list(),
    enabled: isStaff,
  });
  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const locations = useMemo(() => locationsQuery.data ?? [], [locationsQuery.data]);
  const navCounts: Record<string, number> = {
    devices: devices.length,
    locations: locations.length,
    team: teamMembersQuery.data?.length ?? 0,
    integrations: integrationsQuery.data?.length ?? 0,
    users: staffSummaryQuery.data?.userCount ?? 0,
    appeals: staffAppealsQuery.data?.length ?? 0,
  };
  const onlineCount = devices.filter(isDeviceOnline).length;
  const recentDevices = sidebarPrefs.showRecentActivity && sidebarPrefs.showRecentDevices
    ? [...devices]
        .sort((a, b) => toDate(b.lastUploadAt ?? b.registeredAt).getTime() - toDate(a.lastUploadAt ?? a.registeredAt).getTime())
        .slice(0, sidebarPrefs.recentDevicesLimit)
    : [];
  const recentChats = sidebarPrefs.showRecentActivity && sidebarPrefs.showRecentChats
    ? [...chats]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, sidebarPrefs.recentChatsLimit)
    : [];

  const [searchQuery, setSearchQuery] = useState('');
  const [searchActiveIndex, setSearchActiveIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [accountToLogout, setAccountToLogout] = useState<StoredAccount | null>(null);
  const [isSwitchSubmenuOpen, setIsSwitchSubmenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const expandMenuTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (expandMenuTimerRef.current !== null) {
      window.clearTimeout(expandMenuTimerRef.current);
    }
  }, []);
  const accountMenuId = useId();
  const accountTooltip = `Account menu for ${username}`;
  const notificationsLabel = unreadNotifications > 0
    ? `Notifications (${unreadNotifications})`
    : 'Notifications';
  const hasUnread = unreadNotifications > 0;
  const displayUnread = hasUnread ? unreadNotifications : unreadNotifications;
  const switchableAccounts = useMemo(
    () => accounts.filter((account) => !isStoredAccountExpired(account) && account.token !== activeToken),
    [accounts, activeToken],
  );

  useDismiss(containerRef, () => setIsAccountMenuOpen(false), {
    enabled: isAccountMenuOpen,
    escape: false,
  });

  useEffect(() => {
    if (searchFocusToken <= 0) return;
    const frame = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [searchFocusToken]);

  const isSearching = searchQuery.trim().length > 0;

  const searchResults = useMemo<SearchResultItem[]>(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return [];

    const results: SearchResultItem[] = [];
    const searchableTabs = [...primaryTabs, ...accountNavTabs, ...(isSuspended ? [{ id: 'appeal', name: 'Appeal' }] : [])];

    for (const tab of searchableTabs) {
      if (tab.name.toLowerCase().includes(term) || tab.id.toLowerCase().includes(term)) {
        results.push({
          id: `tab:${tab.id}`,
          label: tab.name,
          group: 'Pages',
          icon: iconFor(tab.id),
          onSelect: () => {
            onChange(tab.id);
            setSearchQuery('');
            setSearchActiveIndex(0);
          },
        });
      }
    }

    for (const device of devices) {
      const name = device.name?.trim() || `Device ${device.serial}`;
      const match = name.toLowerCase().includes(term) || String(device.serial).includes(term);
      if (match) {
        const temp = device.latestDataPoint?.temperature;
        results.push({
          id: `device:${device.serial}`,
          label: name,
          group: 'Devices',
          meta: typeof temp === 'number' ? formatTemp(temp, { short: true }) : `#${device.serial}`,
          icon: <IconDatabase size={16} strokeWidth={1.5} />,
          onSelect: () => {
            onOpenDevice?.(device.serial);
            setSearchQuery('');
            setSearchActiveIndex(0);
          },
        });
      }
    }

    for (const location of locations) {
      if (location.name.toLowerCase().includes(term)) {
        results.push({
          id: `location:${location.id}`,
          label: location.name,
          group: 'Locations',
          icon: <IconMapPin size={16} strokeWidth={1.5} />,
          onSelect: () => {
            if (onOpenLocation) onOpenLocation(location.id);
            else onChange('locations');
            setSearchQuery('');
            setSearchActiveIndex(0);
          },
        });
      }
    }

    for (const chat of chats) {
      const label = chat.title?.trim() || 'Untitled chat';
      if (label.toLowerCase().includes(term)) {
        results.push({
          id: `chat:${chat.id}`,
          label,
          group: 'Chats',
          icon: <IconMessage size={16} strokeWidth={1.5} />,
          onSelect: () => {
            onOpenChat?.(chat.id);
            setSearchQuery('');
            setSearchActiveIndex(0);
          },
        });
      }
    }

    return results.slice(0, 40);
  }, [searchQuery, primaryTabs, isSuspended, devices, locations, chats, formatTemp, onChange, onOpenDevice, onOpenLocation, onOpenChat]);

  const safeActiveIndex = searchResults.length > 0
    ? Math.min(searchActiveIndex, searchResults.length - 1)
    : -1;

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (searchQuery) {
        setSearchQuery('');
        setSearchActiveIndex(0);
      } else {
        searchInputRef.current?.blur();
      }
      return;
    }

    if (!isSearching || searchResults.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSearchActiveIndex((safeActiveIndex + 1) % searchResults.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSearchActiveIndex((safeActiveIndex - 1 + searchResults.length) % searchResults.length);
    } else if (event.key === 'Enter' && safeActiveIndex >= 0) {
      event.preventDefault();
      searchResults[safeActiveIndex]?.onSelect();
    }
  };

  const handleConfirmLogout = () => {
    const account = accountToLogout;
    setAccountToLogout(null);
    if (account) {
      onLogoutAccount?.(account.token);
    }
  };

  return (
    <aside
      className={`n-sidebar ${pinned ? 'n-sidebar--pinned' : 'n-sidebar--collapsed'}`}
      aria-label="Sidebar"
    >
      <div className="n-sidebar__top">
        {!pinned && onTogglePinned ? (
          <button
            type="button"
            className="n-sidebar__brand n-sidebar__brand--expand sq-pill"
            onClick={onTogglePinned}
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <span className="n-sidebar__logo-wrap" aria-hidden="true">
              <img src={logo} alt="" className="n-sidebar__logo" />
              <span className="n-sidebar__expand-icon">
                <IconLayoutSidebar size={16} strokeWidth={1.5} />
              </span>
            </span>
          </button>
        ) : (
          <div className="n-sidebar__brand">
            <img src={logo} alt="Ayphr" className="n-sidebar__logo" />
            <span className="n-sidebar__title">Ayphr</span>
          </div>
        )}
        {pinned && onTogglePinned && (
          <button
            type="button"
            className="n-sidebar__collapse-btn sq-pill"
            onClick={onTogglePinned}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
          >
            <IconLayoutSidebar size={16} strokeWidth={1.5} />
          </button>
        )}
      </div>

      <div
        className="n-sidebar__search sq-border"
        onClick={() => {
          if (!pinned) onRequestExpand?.();
          searchInputRef.current?.focus();
        }}
      >
        <IconSearch size={16} strokeWidth={1.5} className="n-sidebar__search-icon" aria-hidden="true" />
        <input
          ref={searchInputRef}
          type="search"
          className="n-sidebar__search-input"
          placeholder="Search"
          value={searchQuery}
          onChange={(event) => {
            setSearchQuery(event.target.value);
            setSearchActiveIndex(0);
          }}
          onFocus={() => {
            if (!pinned) onRequestExpand?.();
          }}
          onKeyDown={handleSearchKeyDown}
          aria-label="Search pages, devices, locations, and chats"
        />
        {isSearching ? (
          <button
            type="button"
            className="n-sidebar__search-clear"
            aria-label="Clear search"
            onClick={(event) => {
              event.stopPropagation();
              setSearchQuery('');
              setSearchActiveIndex(0);
              searchInputRef.current?.focus();
            }}
          >
            <IconX size={14} strokeWidth={1.5} />
          </button>
        ) : (
          <span className="n-sidebar__search-kbd" aria-hidden="true">
            <kbd>⌘</kbd>
            <kbd>K</kbd>
          </span>
        )}
      </div>

      {isSearching ? (
        <div className="n-sidebar__search-results" role="listbox" aria-label="Search results">
          {searchResults.length === 0 ? (
            <p className="n-sidebar__search-empty">No matches for “{searchQuery.trim()}”</p>
          ) : (
            searchResults.map((item, idx) => {
              const showGroup = idx === 0 || searchResults[idx - 1]?.group !== item.group;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div className="n-sidebar__section-heading n-sidebar__section-heading--search">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={idx === safeActiveIndex}
                    className={`n-sidebar__tab sq-pill ${idx === safeActiveIndex ? 'is-search-active' : ''}`}
                    onMouseEnter={() => setSearchActiveIndex(idx)}
                    onClick={item.onSelect}
                  >
                    <span className="n-sidebar__icon" aria-hidden="true">{item.icon}</span>
                    <span className="n-sidebar__label">{item.label}</span>
                    {item.meta && <span className="n-sidebar__count">{item.meta}</span>}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
      ) : (
        <>
          <div className="n-sidebar__section-heading">Navigation</div>

          <nav className="n-sidebar__tabs" aria-label="Primary">
            {isSuspended ? (
              <>
                <button
                  className={`n-sidebar__tab ${activeTab === 'appeal' ? '' : 'active sq-border'}`}
                  type="button"
                  onClick={() => onChange('overview')}
                  aria-label="Suspension"
                  aria-current={activeTab !== 'appeal' ? 'page' : undefined}
                >
                  <span className="n-sidebar__icon" aria-hidden="true">{iconFor('suspension')}</span>
                  <span className="n-sidebar__label">Suspension</span>
                </button>
                <button
                  className={`n-sidebar__tab ${activeTab === 'appeal' ? 'active sq-border' : ''}`}
                  type="button"
                  onClick={() => onChange('appeal')}
                  aria-label="Appeal"
                  aria-current={activeTab === 'appeal' ? 'page' : undefined}
                >
                  <span className="n-sidebar__icon" aria-hidden="true">{iconFor('appeal')}</span>
                  <span className="n-sidebar__label">Appeal</span>
                </button>
              </>
            ) : (
              primaryTabs.map((t) => {
                const isActive = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    className={`n-sidebar__tab ${isActive ? 'active sq-border' : 'sq-pill'} ${t.id === 'assistant' ? 'n-sidebar__tab--iris' : ''}`}
                    onClick={() => onChange(t.id)}
                    type="button"
                    aria-label={t.name}
                    title={t.name}
                    aria-current={isActive ? 'page' : undefined}
                    onMouseEnter={() => preloadDashboardTab(t.id)}
                    onFocus={() => preloadDashboardTab(t.id)}
                  >
                    <span className="n-sidebar__icon" aria-hidden="true">{iconFor(t.id)}</span>
                    <span className="n-sidebar__label">{t.name}</span>
                    {(navCounts[t.id] ?? 0) > 0 && (
                      <span className="n-sidebar__count" title={navCounts[t.id].toLocaleString()}>
                        {formatCompactCount(navCounts[t.id])}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </nav>

          {(recentDevices.length > 0 || recentChats.length > 0) && (
            <>
              <div className="n-sidebar__recent">
                <div className="n-sidebar__section-heading n-sidebar__section-heading--inner">
                  <span>{recentDevices.length > 0 ? 'Sensors' : 'Recent'}</span>
                  {recentDevices.length > 0 && (
                    <span className="n-sidebar__section-meta">{onlineCount}/{devices.length}</span>
                  )}
                </div>
                {recentDevices.map((device, index) => {
                  const online = isDeviceOnline(device);
                  const dotColor = online ? DOT_PALETTE[index % DOT_PALETTE.length] : '#52525b';
                  const temp = device.latestDataPoint?.temperature;
                  const readingLabel = typeof temp === 'number' ? formatTemp(temp, { short: true }) : online ? 'Live' : 'Off';
                  return (
                    <button
                      key={`device:${device.serial}`}
                      type="button"
                      className="n-sidebar__recent-item sq-pill"
                      onClick={() => onOpenDevice?.(device.serial)}
                      title={device.name?.trim() || `Device ${device.serial}`}
                    >
                      <span
                        className="n-sidebar__dot"
                        style={{ backgroundColor: dotColor }}
                        aria-hidden="true"
                      />
                      <span className="n-sidebar__recent-label">{device.name?.trim() || `Device ${device.serial}`}</span>
                      <span className="n-sidebar__recent-count">{readingLabel}</span>
                    </button>
                  );
                })}
                {recentChats.map((chat) => (
                  <button
                    key={`chat:${chat.id}`}
                    type="button"
                    className="n-sidebar__recent-item sq-pill"
                    onClick={() => onOpenChat?.(chat.id)}
                    title={chat.title}
                  >
                    <span className="n-sidebar__dot" style={{ backgroundColor: '#a78bfa' }} aria-hidden="true" />
                    <span className="n-sidebar__recent-label">{chat.title || 'Untitled chat'}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <div className="n-sidebar__spacer" />

      <div
        className={`n-sidebar__unread-slot${hasUnread ? ' is-visible' : ''}`}
        aria-hidden={!hasUnread}
      >
        <div className="n-sidebar__unread-slot-inner">
          <button
            type="button"
            className="n-sidebar__unread-indicator sq-border"
            onClick={() => onChange('notifications')}
            tabIndex={hasUnread ? 0 : -1}
            aria-label={`${displayUnread} unread notification${displayUnread === 1 ? '' : 's'}. Open notifications`}
            title={`${displayUnread} unread notification${displayUnread === 1 ? '' : 's'}`}
          >
            <span className="n-sidebar__icon" aria-hidden="true">
              <IconBell size={16} strokeWidth={1.5} className="n-sidebar__unread-bell" />
            </span>
            <span className="n-sidebar__unread-text">Notifications</span>
            <span className="n-sidebar__unread-count" aria-hidden="true">
              {formatCompactCount(displayUnread)}
            </span>
          </button>
        </div>
      </div>

      <div
        className="n-sidebar__accountDisplay n-sidebar__accountDisplay--clickable"
        ref={containerRef}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !isAccountMenuOpen) return;
          event.stopPropagation();
          setIsAccountMenuOpen(false);
          setIsSwitchSubmenuOpen(false);
          accountButtonRef.current?.focus();
        }}
      >
        <button
          ref={accountButtonRef}
          type="button"
          className="n-sidebar__accountButton sq-pill"
          onClick={() => {
            if (!pinned && onRequestExpand) {
              onRequestExpand();
              if (expandMenuTimerRef.current !== null) {
                window.clearTimeout(expandMenuTimerRef.current);
              }
              expandMenuTimerRef.current = window.setTimeout(() => {
                setIsAccountMenuOpen(true);
                expandMenuTimerRef.current = null;
              }, 160);
              return;
            }
            setIsAccountMenuOpen((open) => !open);
            if (isAccountMenuOpen) setIsSwitchSubmenuOpen(false);
          }}
          aria-expanded={isAccountMenuOpen}
          aria-controls={accountMenuId}
          aria-label={accountTooltip}
        >
          <UsernameDisplay username={username} badges={badges} country={country ?? undefined} avatarUrl={avatarUrl} avatarSize={26} />
          <span className={`n-sidebar__accountChevron ${isAccountMenuOpen ? 'is-open' : ''}`} aria-hidden="true">
            <IconChevronDown size={16} strokeWidth={1.5} />
          </span>
        </button>

        {isAccountMenuOpen && (
          <div
            className="n-sidebar__accountMenu sq-border"
            id={accountMenuId}
            role="menu"
            aria-label="Account menu"
          >
            <div className="n-sidebar__accountMenuSection">
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('profile'); setIsAccountMenuOpen(false); }}>
                <IconUser size={16} strokeWidth={1.5} />
                <span>Profile</span>
              </button>
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('settings'); setIsAccountMenuOpen(false); }}>
                <IconSettings size={16} strokeWidth={1.5} />
                <span>Settings</span>
              </button>
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('notifications'); setIsAccountMenuOpen(false); }}>
                <IconBell size={16} strokeWidth={1.5} />
                <span>{notificationsLabel}</span>
              </button>
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('credits'); setIsAccountMenuOpen(false); }}>
                <IconCoin size={16} strokeWidth={1.5} />
                <span>Credits{credits ? ` · ${formatCredits(credits.available)}` : ''}</span>
              </button>
              {onOpenKeyboardShortcuts && (
                <button
                  type="button"
                  role="menuitem"
                  className="n-sidebar__accountMenuItem sq-pill"
                  onClick={onOpenKeyboardShortcuts}
                >
                  <IconKeyboard size={16} strokeWidth={1.5} />
                  <span>Keyboard shortcuts</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="n-sidebar__accountMenuItem sq-pill"
                onClick={() => {
                  setIsAccountMenuOpen(false);
                  setIsCustomiseOpen(true);
                }}
              >
                <IconLayoutSidebar size={16} strokeWidth={1.5} />
                <span>Customise sidebar</span>
              </button>
            </div>

            {switchableAccounts.length > 0 && (
              <div className="n-sidebar__accountMenuSection">
                <button
                  type="button"
                  className="n-sidebar__accountMenuItem n-sidebar__accountMenuItem--submenu sq-pill"
                  onClick={() => setIsSwitchSubmenuOpen((open) => !open)}
                  aria-expanded={isSwitchSubmenuOpen}
                >
                  <IconArrowsExchange size={16} strokeWidth={1.5} />
                  <span>Switch account</span>
                  <IconChevronDown size={16} strokeWidth={1.5} className={`n-sidebar__submenuChevron ${isSwitchSubmenuOpen ? 'is-open' : ''}`} />
                </button>
                {isSwitchSubmenuOpen && (
                  <div className="n-sidebar__accountSubmenu n-sidebar__accountSubmenu--floating sq-border">
                    {switchableAccounts.map((account) => (
                        <div key={account.user.uuid} className="n-sidebar__accountSubmenuItem">
                          <button
                            type="button"
                            className="n-sidebar__accountSubmenuSwitch sq-pill"
                            onClick={() => {
                              onSwitchAccount?.(account.token);
                              setIsAccountMenuOpen(false);
                              setIsSwitchSubmenuOpen(false);
                            }}
                          >
                            <span>{account.user.username}</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className="n-sidebar__accountSubmenuLogout"
                            aria-label={`Sign out ${account.user.username}`}
                            onClick={() => setAccountToLogout(account)}
                          >
                            <IconLogout size={16} strokeWidth={1.5} />
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}

            <div className="n-sidebar__accountMenuSection n-sidebar__accountMenuSection--bottom">
              <button
                type="button"
                role="menuitem"
                className="n-sidebar__accountMenuItem n-sidebar__accountMenuItem--danger sq-pill"
                onClick={() => {
                  if (activeToken) onLogoutAccount?.(activeToken);
                  setIsAccountMenuOpen(false);
                }}
              >
                <IconLogout size={16} strokeWidth={1.5} />
                <span>Log out</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={accountToLogout !== null}
        title="Sign out account"
        confirmText="Sign out"
        cancelText="Cancel"
        isDangerous
        onConfirm={handleConfirmLogout}
        onCancel={() => setAccountToLogout(null)}
      >
        {accountToLogout && (
          <p>
            Sign out <strong>{accountToLogout.user.username}</strong>? That account will need to log in again.
          </p>
        )}
      </ConfirmDialog>

      <SidebarCustomiseModal
        isOpen={isCustomiseOpen}
        onClose={() => setIsCustomiseOpen(false)}
        tabs={availablePrimaryTabs.map((tab) => ({
          id: tab.id,
          name: tab.name,
          icon: iconFor(tab.id),
        }))}
        prefs={sidebarPrefs}
        onChange={updateSidebarPrefs}
      />
    </aside>
  );
};

export default Sidebar;
