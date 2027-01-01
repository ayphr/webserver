import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import './Sidebar.css';
import logo from '../../assets/logo.svg';
import {
  IconSettings,
  IconUser,
  IconDatabase,
  IconMapPin,
  IconLogout,
  IconCoin,
  IconMessage,
  IconBell,
  IconKeyboard,
  IconChevronDown,
  IconArrowsExchange,
  IconSearch,
  IconLayoutSidebar,
  IconGripVertical,
  IconX,
  IconUserPlus,
  IconLifebuoy,
} from '@tabler/icons-react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Avatar, Tooltip, UsernameDisplay } from '../common';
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
import { useFeatureFlags } from '../../lib/hooks/useFeatureFlags';
import { formatCredits } from '../../lib/credits';
import type { BadgeId, CreditBalance, DeviceAlert } from '@common/types';
import { preloadDashboardTab } from '../../lib/query/prefetch';
import { loadSidebarPrefs, saveSidebarPrefs, type SidebarPrefs, type SidebarRecentWidgetId } from './sidebarPrefs';
import { ACCOUNT_NAV_TABS, STAFF_SIDEBAR_TABS, getAvailableSidebarTabs, sidebarIconFor, type SidebarTabItem } from './sidebarTabs';

type Tab = SidebarTabItem;

const iconFor = sidebarIconFor;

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
  activeUserUuid?: string | null;
  onSwitchAccount?: (userUuid: string) => void;
  onLogoutAccount?: (userUuid: string) => void;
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
  isCustomising?: boolean;
  onStartCustomising?: () => void;
  sidebarPrefs?: SidebarPrefs;
  onSidebarPrefsChange?: (next: SidebarPrefs) => void;
  id?: string;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
};

const DOT_PALETTE = ['#4ade80', '#60a5fa', '#f59e0b', '#f472b6', '#a78bfa'];

function SortableSidebarTab({
  tab,
  canRemove,
  onRemove,
}: {
  tab: Tab;
  canRemove: boolean;
  onRemove: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: `sidebar-tab:${tab.id}`,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
      }}
      className={`n-sidebar__tab n-sidebar__tab--customising${isDragging ? ' is-dragging' : ''}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="n-sidebar__dragHandle"
        aria-label={`Drag to reorder ${tab.name}`}
        {...attributes}
        {...listeners}
      >
        <IconGripVertical size={14} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <span className="n-sidebar__icon" aria-hidden="true">{iconFor(tab.id)}</span>
      <span className="n-sidebar__label">{tab.name}</span>
      <button
        type="button"
        className="n-sidebar__removeBtn"
        onClick={() => onRemove(tab.id)}
        disabled={!canRemove}
        aria-label={`Remove ${tab.name} from sidebar`}
      >
        <IconX size={14} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}

function SortableSidebarWidget({
  widgetId,
  title,
  meta,
  onRemove,
  children,
}: {
  widgetId: SidebarRecentWidgetId;
  title: string;
  meta?: string;
  onRemove: (id: SidebarRecentWidgetId) => void;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: `sidebar-widget:${widgetId}`,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
      }}
      className={`n-sidebar__recent n-sidebar__recent--customising${isDragging ? ' is-dragging' : ''}`}
    >
      <div className="n-sidebar__section-heading n-sidebar__section-heading--inner n-sidebar__section-heading--customising">
        <div className="n-sidebar__sectionTitleGroup">
          <button
            type="button"
            ref={setActivatorNodeRef}
            className="n-sidebar__dragHandle"
            aria-label={`Drag to reorder ${title} widget`}
            {...attributes}
            {...listeners}
          >
            <IconGripVertical size={14} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <span>{title}</span>
        </div>
        <div className="n-sidebar__sectionActions">
          {meta && <span className="n-sidebar__section-meta">{meta}</span>}
          <button
            type="button"
            className="n-sidebar__removeBtn"
            onClick={() => onRemove(widgetId)}
            aria-label={`Remove ${title} widget from sidebar`}
          >
            <IconX size={14} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      </div>
      {children}
    </div>
  );
}

export const Sidebar: React.FC<Props> = ({
  activeTab,
  onChange,
  username = 'unknown',
  email,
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
  activeUserUuid = null,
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
  isCustomising = false,
  onStartCustomising,
  sidebarPrefs: controlledSidebarPrefs,
  onSidebarPrefsChange,
  id,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const [internalSidebarPrefs, setInternalSidebarPrefs] = useState<SidebarPrefs>(loadSidebarPrefs);
  const sidebarPrefs = controlledSidebarPrefs ?? internalSidebarPrefs;

  const updateSidebarPrefs = (next: SidebarPrefs) => {
    if (controlledSidebarPrefs === undefined) setInternalSidebarPrefs(next);
    saveSidebarPrefs(next);
    onSidebarPrefsChange?.(next);
  };

  const allTabs = getAvailableSidebarTabs({ isTeamMember, canUseAlertsAndWebhooks, isStaff });
  const orderedPrimaryTabs = sidebarPrefs.tabOrder
    .map((id) => allTabs.find((tab) => tab.id === id))
    .filter((tab): tab is Tab => Boolean(tab));
  const missingPrimaryTabs = allTabs.filter((tab) => !sidebarPrefs.tabOrder.includes(tab.id));
  const availablePrimaryTabs = [...orderedPrimaryTabs, ...missingPrimaryTabs];
  const staffTabIds = useMemo(() => new Set(STAFF_SIDEBAR_TABS.map((tab) => tab.id)), []);
  const primaryTabs = availablePrimaryTabs.filter((tab) => !sidebarPrefs.hiddenTabs.includes(tab.id));
  const navTabs = primaryTabs.filter((tab) => !staffTabIds.has(tab.id));
  const staffTabs = isStaff ? primaryTabs.filter((tab) => staffTabIds.has(tab.id)) : [];

  const { setNodeRef: setTabsDropRef, isOver: isOverTabs } = useDroppable({
    id: 'sidebar-tabs',
    disabled: !isCustomising,
  });
  const { setNodeRef: setWidgetsDropRef, isOver: isOverWidgets } = useDroppable({
    id: 'sidebar-widgets',
    disabled: !isCustomising,
  });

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
  const staffTicketsSummaryQuery = useQuery({
    queryKey: queryKeys.staffTicketsSummary(),
    queryFn: () => api.support.staff.summary(),
    enabled: isStaff,
  });
  const { isEnabled: isFlagEnabled } = useFeatureFlags();
  const automationsEnabled = isFlagEnabled('automations.enabled');
  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const locations = useMemo(() => locationsQuery.data ?? [], [locationsQuery.data]);
  const deviceSerialsKey = devices.map((d) => d.serial).join(',');
  const irisAutomationsQuery = useQuery({
    queryKey: ['assistant', 'automations'],
    queryFn: async () => (await api.assistant.getAutomations()).automations,
    enabled: !isSuspended && automationsEnabled,
  });
  const alertsQuery = useQuery({
    queryKey: ['alerts', 'all', deviceSerialsKey],
    enabled: !isSuspended && automationsEnabled && isTeamMember && canUseAlertsAndWebhooks && devices.length > 0,
    queryFn: async () => {
      const lists = await Promise.all(
        devices.map((d) => api.alerts.list(d.serial).catch(() => [] as DeviceAlert[])),
      );
      return lists.flat();
    },
  });
  const navCounts: Record<string, number> = {
    devices: devices.length,
    locations: locations.length,
    automations: (alertsQuery.data?.length ?? 0) + (irisAutomationsQuery.data?.length ?? 0),
    team: teamMembersQuery.data?.length ?? 0,
    integrations: integrationsQuery.data?.length ?? 0,
    users: staffSummaryQuery.data?.userCount ?? 0,
    appeals: staffAppealsQuery.data?.length ?? 0,
    tickets: staffTicketsSummaryQuery.data?.badgeCount ?? 0,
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
  const searchResultsRef = useRef<HTMLDivElement>(null);
  const searchResultsId = useId();
  const isMac = useMemo(
    () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent),
    [],
  );

  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isAccountMenuMounted, setIsAccountMenuMounted] = useState(false);
  const [isAccountMenuClosing, setIsAccountMenuClosing] = useState(false);
  const [accountToLogout, setAccountToLogout] = useState<StoredAccount | null>(null);
  const [isSwitchSubmenuOpen, setIsSwitchSubmenuOpen] = useState(false);
  const [isSwitchSubmenuMounted, setIsSwitchSubmenuMounted] = useState(false);
  const [isSwitchSubmenuClosing, setIsSwitchSubmenuClosing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const switchTriggerRef = useRef<HTMLButtonElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const menuExitTimerRef = useRef<number | null>(null);
  const submenuExitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isAccountMenuOpen) {
      if (menuExitTimerRef.current !== null) {
        window.clearTimeout(menuExitTimerRef.current);
        menuExitTimerRef.current = null;
      }
      setIsAccountMenuMounted(true);
      setIsAccountMenuClosing(false);
      requestAnimationFrame(() => {
        const firstItem = accountMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
        firstItem?.focus();
      });
    } else if (isAccountMenuMounted) {
      setIsAccountMenuClosing(true);
      setIsSwitchSubmenuOpen(false);
      menuExitTimerRef.current = window.setTimeout(() => {
        setIsAccountMenuMounted(false);
        setIsAccountMenuClosing(false);
        menuExitTimerRef.current = null;
      }, 150);
    }
    return () => {
      if (menuExitTimerRef.current !== null) {
        window.clearTimeout(menuExitTimerRef.current);
      }
    };
  }, [isAccountMenuOpen, isAccountMenuMounted]);

  useEffect(() => {
    if (isSwitchSubmenuOpen && isAccountMenuOpen) {
      if (submenuExitTimerRef.current !== null) {
        window.clearTimeout(submenuExitTimerRef.current);
        submenuExitTimerRef.current = null;
      }
      setIsSwitchSubmenuMounted(true);
      setIsSwitchSubmenuClosing(false);
    } else if (isSwitchSubmenuMounted) {
      setIsSwitchSubmenuClosing(true);
      submenuExitTimerRef.current = window.setTimeout(() => {
        setIsSwitchSubmenuMounted(false);
        setIsSwitchSubmenuClosing(false);
        submenuExitTimerRef.current = null;
      }, 130);
    }
    return () => {
      if (submenuExitTimerRef.current !== null) {
        window.clearTimeout(submenuExitTimerRef.current);
      }
    };
  }, [isSwitchSubmenuOpen, isAccountMenuOpen, isSwitchSubmenuMounted]);

  const accountMenuId = useId();
  const isCollapsed = !pinned && !mobileOpen;
  const withCollapsedTooltip = (content: string, node: React.ReactElement, key?: string) => (
    <Tooltip key={key} content={content} disabled={!isCollapsed}>{node}</Tooltip>
  );
  const accountTooltip = `Account menu for ${username}`;
  const hasUnread = unreadNotifications > 0;
  const switchableAccounts = useMemo(
    () => accounts.filter((account) => !isStoredAccountExpired(account) && account.user.uuid !== activeUserUuid),
    [accounts, activeUserUuid],
  );

  const closeAccountMenu = () => {
    setIsAccountMenuOpen(false);
    setIsSwitchSubmenuOpen(false);
  };

  useDismiss(containerRef, closeAccountMenu, {
    enabled: isAccountMenuOpen,
    escape: false,
  });

  const handleAccountMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isAccountMenuOpen) return;

    const target = event.target as HTMLElement;
    const inSubmenu = Boolean(submenuRef.current?.contains(target));
    const scope = inSubmenu ? submenuRef.current : accountMenuRef.current;

    if (event.key === 'Escape') {
      event.stopPropagation();
      if (inSubmenu && isSwitchSubmenuOpen) {
        setIsSwitchSubmenuOpen(false);
        switchTriggerRef.current?.focus();
        return;
      }
      closeAccountMenu();
      accountButtonRef.current?.focus();
      return;
    }

    if (event.key === 'ArrowRight' && target === switchTriggerRef.current && switchableAccounts.length > 0) {
      event.preventDefault();
      setIsSwitchSubmenuOpen(true);
      requestAnimationFrame(() => {
        submenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
      });
      return;
    }

    if (event.key === 'ArrowLeft' && inSubmenu) {
      event.preventDefault();
      setIsSwitchSubmenuOpen(false);
      switchTriggerRef.current?.focus();
      return;
    }

    if (!scope) return;
    const items = Array.from(
      scope.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    ).filter((el) => inSubmenu || !submenuRef.current?.contains(el));
    if (items.length === 0) return;

    const currentIndex = items.indexOf(target as HTMLButtonElement);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
      items[next]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = currentIndex < 0 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length;
      items[prev]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (
      event.key.length === 1
      && !event.ctrlKey
      && !event.metaKey
      && !event.altKey
      && event.key.trim().length > 0
    ) {
      const char = event.key.toLowerCase();
      const ordered = currentIndex >= 0
        ? [...items.slice(currentIndex + 1), ...items.slice(0, currentIndex + 1)]
        : items;
      const match = ordered.find((el) => el.textContent?.trim().toLowerCase().startsWith(char));
      if (match) {
        event.preventDefault();
        match.focus();
      }
    }
  };

  useEffect(() => {
    if (searchFocusToken <= 0) return;
    const frame = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [searchFocusToken]);

  const isSearching = searchQuery.trim().length > 0;

  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const searchResults = useMemo<SearchResultItem[]>(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return [];

    const results: SearchResultItem[] = [];
    const searchableTabs = [...primaryTabs, ...ACCOUNT_NAV_TABS, ...(isSuspended ? [{ id: 'appeal', name: 'Appeal' }] : [])];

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
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  }, [searchQuery, primaryTabs, isSuspended, devices, locations, chats, formatTemp, onChange, onOpenDevice, onOpenLocation, onOpenChat]);

  const safeActiveIndex = searchResults.length > 0
    ? Math.min(searchActiveIndex, searchResults.length - 1)
    : -1;
  const searchActiveOptionId = isSearching && safeActiveIndex >= 0
    ? `${searchResultsId}-opt-${safeActiveIndex}`
    : undefined;

  useEffect(() => {
    if (!isSearching || safeActiveIndex < 0) return;
    const activeEl = searchResultsRef.current?.querySelector<HTMLElement>(`[id="${searchResultsId}-opt-${safeActiveIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [isSearching, safeActiveIndex, searchResultsId]);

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
      onLogoutAccount?.(account.user.uuid);
    }
  };

  return (
    <aside
      id={id}
      className={`n-sidebar ${pinned ? 'n-sidebar--pinned' : 'n-sidebar--collapsed'}${mobileOpen ? ' n-sidebar--mobile-open' : ''}`}
      aria-label="Sidebar"
    >
      <div className="n-sidebar__top">
        {!pinned && !mobileOpen && onTogglePinned ? (
          <Tooltip content="Expand sidebar">
            <button
              type="button"
              className="n-sidebar__brand n-sidebar__brand--expand sq-pill"
              onClick={onTogglePinned}
              aria-label="Expand sidebar"
            >
              <span className="n-sidebar__logo-wrap" aria-hidden="true">
                <img src={logo} alt="" width={24} height={24} className="n-sidebar__logo" />
                <span className="n-sidebar__expand-icon">
                  <IconLayoutSidebar size={16} strokeWidth={1.5} />
                </span>
              </span>
            </button>
          </Tooltip>
        ) : (
          <div className="n-sidebar__brand">
            <img src={logo} alt="Ayphr" width={24} height={24} className="n-sidebar__logo" />
            <span className="n-sidebar__title">Ayphr</span>
          </div>
        )}
        {pinned && onTogglePinned && (
          <button
            type="button"
            className="n-sidebar__collapse-btn sq-pill"
            onClick={onTogglePinned}
            aria-label="Collapse sidebar"
          >
            <IconLayoutSidebar size={16} strokeWidth={1.5} />
          </button>
        )}
        {onCloseMobile && (
          <button
            type="button"
            className="n-sidebar__mobile-close sq-pill"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <IconX size={18} strokeWidth={1.5} />
          </button>
        )}
      </div>

      <div
        role="search"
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
          placeholder="Search…"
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
          aria-expanded={isSearching}
          aria-controls={searchResultsId}
          aria-activedescendant={searchActiveOptionId}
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
            {isMac ? (
              <>
                <kbd>⌘</kbd>
                <kbd>K</kbd>
              </>
            ) : (
              <>
                <kbd>Ctrl</kbd>
                <kbd>K</kbd>
              </>
            )}
          </span>
        )}
      </div>

      <div className="n-sidebar__scroll">
      {isSearching ? (
        <div
          ref={searchResultsRef}
          id={searchResultsId}
          className="n-sidebar__search-results"
          role="listbox"
          aria-label="Search results"
        >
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
                    id={`${searchResultsId}-opt-${idx}`}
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

          <nav
            ref={setTabsDropRef}
            className={`n-sidebar__tabs${isCustomising && isOverTabs ? ' is-drop-target' : ''}`}
            aria-label="Primary"
          >
            {isSuspended ? (
              <>
                {withCollapsedTooltip(
                  'Suspension',
                  <button
                    className={`n-sidebar__tab ${activeTab === 'appeal' ? '' : 'active sq-border'}`}
                    type="button"
                    onClick={() => onChange('overview')}
                    aria-label="Suspension"
                    aria-current={activeTab !== 'appeal' ? 'page' : undefined}
                  >
                    <span className="n-sidebar__icon" aria-hidden="true">{iconFor('suspension')}</span>
                    <span className="n-sidebar__label">Suspension</span>
                  </button>,
                  'suspension',
                )}
                {withCollapsedTooltip(
                  'Appeal',
                  <button
                    className={`n-sidebar__tab ${activeTab === 'appeal' ? 'active sq-border' : ''}`}
                    type="button"
                    onClick={() => onChange('appeal')}
                    aria-label="Appeal"
                    aria-current={activeTab === 'appeal' ? 'page' : undefined}
                  >
                    <span className="n-sidebar__icon" aria-hidden="true">{iconFor('appeal')}</span>
                    <span className="n-sidebar__label">Appeal</span>
                  </button>,
                  'appeal',
                )}
              </>
            ) : isCustomising ? (
              <SortableContext
                items={navTabs.map((t) => `sidebar-tab:${t.id}`)}
                strategy={verticalListSortingStrategy}
              >
                {navTabs.map((t) => (
                  <SortableSidebarTab
                    key={t.id}
                    tab={t}
                    canRemove={primaryTabs.length > 1}
                    onRemove={(id) => {
                      if (primaryTabs.length <= 1 || sidebarPrefs.hiddenTabs.includes(id)) return;
                      updateSidebarPrefs({
                        ...sidebarPrefs,
                        hiddenTabs: [...sidebarPrefs.hiddenTabs, id],
                      });
                    }}
                  />
                ))}
              </SortableContext>
            ) : (
              navTabs.map((t) => {
                const isActive = activeTab === t.id;
                const btn = (
                  <button
                    className={`n-sidebar__tab ${isActive ? 'active sq-border' : 'sq-pill'} ${t.id === 'assistant' ? 'n-sidebar__tab--iris' : ''}`}
                    onClick={() => onChange(t.id)}
                    type="button"
                    aria-label={t.name}
                    aria-current={isActive ? 'page' : undefined}
                    onMouseEnter={() => preloadDashboardTab(t.id)}
                    onFocus={() => preloadDashboardTab(t.id)}
                  >
                    <span className="n-sidebar__icon" aria-hidden="true">{iconFor(t.id)}</span>
                    <span className="n-sidebar__label">{t.name}</span>
                    {(navCounts[t.id] ?? 0) > 0 && (
                      <span className="n-sidebar__count">
                        {formatCompactCount(navCounts[t.id])}
                      </span>
                    )}
                  </button>
                );
                return withCollapsedTooltip(t.name, btn, t.id);
              })
            )}
          </nav>

          {!isSuspended && staffTabs.length > 0 && (
            <>
              <div className="n-sidebar__section-heading">Staff</div>
              <nav className="n-sidebar__tabs" aria-label="Staff">
                {isCustomising ? (
                  <SortableContext
                    items={staffTabs.map((t) => `sidebar-tab:${t.id}`)}
                    strategy={verticalListSortingStrategy}
                  >
                    {staffTabs.map((t) => (
                      <SortableSidebarTab
                        key={t.id}
                        tab={t}
                        canRemove={primaryTabs.length > 1}
                        onRemove={(id) => {
                          if (primaryTabs.length <= 1 || sidebarPrefs.hiddenTabs.includes(id)) return;
                          updateSidebarPrefs({
                            ...sidebarPrefs,
                            hiddenTabs: [...sidebarPrefs.hiddenTabs, id],
                          });
                        }}
                      />
                    ))}
                  </SortableContext>
                ) : (
                  staffTabs.map((t) => {
                    const isActive = activeTab === t.id;
                    const btn = (
                      <button
                        className={`n-sidebar__tab ${isActive ? 'active sq-border' : 'sq-pill'}`}
                        onClick={() => onChange(t.id)}
                        type="button"
                        aria-label={t.name}
                        aria-current={isActive ? 'page' : undefined}
                        onMouseEnter={() => preloadDashboardTab(t.id)}
                        onFocus={() => preloadDashboardTab(t.id)}
                      >
                        <span className="n-sidebar__icon" aria-hidden="true">{iconFor(t.id)}</span>
                        <span className="n-sidebar__label">{t.name}</span>
                        {(navCounts[t.id] ?? 0) > 0 && (
                          <span className="n-sidebar__count">
                            {formatCompactCount(navCounts[t.id])}
                          </span>
                        )}
                      </button>
                    );
                    return withCollapsedTooltip(t.name, btn, t.id);
                  })
                )}
              </nav>
            </>
          )}

          {(() => {
            const activeWidgets: SidebarRecentWidgetId[] = isCustomising
              ? sidebarPrefs.recentOrder.filter((widget) => (
                sidebarPrefs.showRecentActivity
                && (widget === 'devices' ? sidebarPrefs.showRecentDevices : sidebarPrefs.showRecentChats)
              ))
              : sidebarPrefs.recentOrder.filter((widget) => (
                sidebarPrefs.showRecentActivity
                && (widget === 'devices'
                  ? sidebarPrefs.showRecentDevices && recentDevices.length > 0
                  : sidebarPrefs.showRecentChats && recentChats.length > 0)
              ));

            const renderWidgetContent = (widget: SidebarRecentWidgetId) => {
              if (widget === 'devices') {
                if (recentDevices.length === 0) {
                  return <div className="n-sidebar__recent-empty">No recent devices</div>;
                }
                return recentDevices.map((device, index) => {
                  const online = isDeviceOnline(device);
                  const dotColor = online ? DOT_PALETTE[index % DOT_PALETTE.length] : '#52525b';
                  const temp = device.latestDataPoint?.temperature;
                  const readingLabel = typeof temp === 'number' ? formatTemp(temp, { short: true }) : online ? 'Live' : 'Off';
                  return (
                    <button
                      key={`device:${device.serial}`}
                      type="button"
                      className="n-sidebar__recent-item sq-pill"
                      onClick={() => !isCustomising && onOpenDevice?.(device.serial)}
                      disabled={isCustomising}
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
                });
              }

              if (recentChats.length === 0) {
                return <div className="n-sidebar__recent-empty">No recent chats</div>;
              }
              return recentChats.map((chat) => (
                <button
                  key={`chat:${chat.id}`}
                  type="button"
                  className="n-sidebar__recent-item sq-pill"
                  onClick={() => !isCustomising && onOpenChat?.(chat.id)}
                  disabled={isCustomising}
                >
                  <span className="n-sidebar__dot" style={{ backgroundColor: '#a78bfa' }} aria-hidden="true" />
                  <span className="n-sidebar__recent-label">{chat.title || 'Untitled chat'}</span>
                </button>
              ));
            };

            const removeWidget = (widget: SidebarRecentWidgetId) => {
              if (widget === 'devices') {
                updateSidebarPrefs({ ...sidebarPrefs, showRecentDevices: false });
              } else {
                updateSidebarPrefs({ ...sidebarPrefs, showRecentChats: false });
              }
            };

            if (isCustomising) {
              return (
                <div
                  ref={setWidgetsDropRef}
                  className={`n-sidebar__widgetsZone${isOverWidgets ? ' is-drop-target' : ''}`}
                >
                  {activeWidgets.length === 0 ? (
                    <div className="n-sidebar__widgetsDropHint">Drop activity widgets here</div>
                  ) : (
                    <SortableContext
                      items={activeWidgets.map((w) => `sidebar-widget:${w}`)}
                      strategy={verticalListSortingStrategy}
                    >
                      {activeWidgets.map((widget) => (
                        <SortableSidebarWidget
                          key={widget}
                          widgetId={widget}
                          title={widget === 'devices' ? 'Devices' : 'Chats'}
                          meta={widget === 'devices' && devices.length > 0 ? `${onlineCount}/${devices.length}` : undefined}
                          onRemove={removeWidget}
                        >
                          {renderWidgetContent(widget)}
                        </SortableSidebarWidget>
                      ))}
                    </SortableContext>
                  )}
                </div>
              );
            }

            if (activeWidgets.length === 0) return null;

            return activeWidgets.map((widget) => (
              <div key={widget} className="n-sidebar__recent">
                <div className="n-sidebar__section-heading n-sidebar__section-heading--inner">
                  <span>{widget === 'devices' ? 'Devices' : 'Chats'}</span>
                  {widget === 'devices' && (
                    <span className="n-sidebar__section-meta">{onlineCount}/{devices.length}</span>
                  )}
                </div>
                {renderWidgetContent(widget)}
              </div>
            ));
          })()}
        </>
      )}

      </div>

      <div
        className={`n-sidebar__unread-slot${hasUnread ? ' is-visible' : ''}`}
        aria-hidden={!hasUnread}
      >
        <div className="n-sidebar__unread-slot-inner">
          {withCollapsedTooltip(
            `${unreadNotifications} unread notification${unreadNotifications === 1 ? '' : 's'}`,
            <button
              type="button"
              className="n-sidebar__unread-indicator sq-border"
              onClick={() => onChange('notifications')}
              tabIndex={hasUnread ? 0 : -1}
              aria-label={`${unreadNotifications} unread notification${unreadNotifications === 1 ? '' : 's'}. Open notifications`}
            >
              <span className="n-sidebar__icon n-sidebar__unread-icon" aria-hidden="true">
                <IconBell size={16} strokeWidth={1.5} className="n-sidebar__unread-bell" />
                <span className="n-sidebar__unread-dot" aria-hidden="true" />
              </span>
              <span className="n-sidebar__unread-text">Notifications</span>
              <span className="n-sidebar__unread-count" aria-hidden="true">
                {formatCompactCount(unreadNotifications)}
              </span>
            </button>,
          )}
        </div>
      </div>

      <div
        className="n-sidebar__accountDisplay n-sidebar__accountDisplay--clickable"
        ref={containerRef}
        onKeyDown={handleAccountMenuKeyDown}
      >
        {withCollapsedTooltip(
          accountTooltip,
          <button
            ref={accountButtonRef}
            type="button"
            className="n-sidebar__accountButton sq-pill"
            onClick={() => {
              if (!pinned && onRequestExpand) {
                onRequestExpand();
                setIsAccountMenuOpen(true);
                return;
              }
              setIsAccountMenuOpen((open) => {
                if (open) setIsSwitchSubmenuOpen(false);
                return !open;
              });
            }}
            aria-haspopup="menu"
            aria-expanded={isAccountMenuOpen}
            aria-controls={accountMenuId}
            aria-label={accountTooltip}
          >
            <UsernameDisplay username={username} badges={badges} country={country ?? undefined} avatarUrl={avatarUrl} avatarSize={26} />
            <span className="n-sidebar__accountAvatarChevron" aria-hidden="true">
              <IconChevronDown size={16} strokeWidth={1.5} className={isAccountMenuOpen ? 'is-open' : ''} />
            </span>
            <span className={`n-sidebar__accountChevron ${isAccountMenuOpen ? 'is-open' : ''}`} aria-hidden="true">
              <IconChevronDown size={16} strokeWidth={1.5} />
            </span>
          </button>,
        )}

        {isAccountMenuMounted && (
          <div
            ref={accountMenuRef}
            className={`n-sidebar__accountMenu sq-border${isAccountMenuClosing ? ' is-closing' : ''}`}
            id={accountMenuId}
            role="menu"
            aria-label="Account menu"
          >
            <div className="n-sidebar__accountMenuHeader">
              <div className="n-sidebar__accountAvatar">
                <Avatar username={username} avatarUrl={avatarUrl} size={30} />
              </div>
              <div className="n-sidebar__accountMenuIdentity">
                <span className="n-sidebar__accountMenuName">{username}</span>
                {email && <span className="n-sidebar__accountMenuEmail">{email}</span>}
              </div>
            </div>

            <div className="n-sidebar__accountMenuSection">
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('profile'); closeAccountMenu(); }}>
                <IconUser size={16} strokeWidth={1.5} />
                <span className="n-sidebar__accountMenuLabel">Profile</span>
              </button>
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('credits'); closeAccountMenu(); }}>
                <IconCoin size={16} strokeWidth={1.5} />
                <span className="n-sidebar__accountMenuLabel">Credits</span>
                {credits && (
                  <span className="n-sidebar__accountMenuMeta">{formatCredits(credits.available)}</span>
                )}
              </button>
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('notifications'); closeAccountMenu(); }}>
                <IconBell size={16} strokeWidth={1.5} />
                <span className="n-sidebar__accountMenuLabel">Notifications</span>
                {hasUnread && (
                  <span className="n-sidebar__accountMenuBadge" aria-label={`${unreadNotifications} unread`}>
                    {formatCompactCount(unreadNotifications)}
                  </span>
                )}
              </button>
            </div>

            <div className="n-sidebar__accountMenuSection">
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('settings'); closeAccountMenu(); }}>
                <IconSettings size={16} strokeWidth={1.5} />
                <span className="n-sidebar__accountMenuLabel">Settings</span>
              </button>
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('team'); closeAccountMenu(); }}>
                <IconUserPlus size={16} strokeWidth={1.5} />
                <span className="n-sidebar__accountMenuLabel">Team</span>
              </button>
              {onStartCustomising && (
                <button
                  type="button"
                  role="menuitem"
                  className="n-sidebar__accountMenuItem sq-pill"
                  onClick={() => {
                    closeAccountMenu();
                    onStartCustomising();
                  }}
                >
                  <IconLayoutSidebar size={16} strokeWidth={1.5} />
                  <span className="n-sidebar__accountMenuLabel">Customise sidebar</span>
                </button>
              )}
            </div>

            <div className="n-sidebar__accountMenuSection">
              <button type="button" role="menuitem" className="n-sidebar__accountMenuItem sq-pill" onClick={() => { onChange('support'); closeAccountMenu(); }}>
                <IconLifebuoy size={16} strokeWidth={1.5} />
                <span className="n-sidebar__accountMenuLabel">Support</span>
              </button>
              {onOpenKeyboardShortcuts && (
                <button
                  type="button"
                  role="menuitem"
                  className="n-sidebar__accountMenuItem sq-pill"
                  onClick={() => {
                    closeAccountMenu();
                    onOpenKeyboardShortcuts();
                  }}
                >
                  <IconKeyboard size={16} strokeWidth={1.5} />
                  <span className="n-sidebar__accountMenuLabel">Keyboard shortcuts</span>
                  <kbd className="n-sidebar__accountMenuKbd" aria-hidden="true">?</kbd>
                </button>
              )}
            </div>

            {switchableAccounts.length > 0 && (
              <div className="n-sidebar__accountMenuSection">
                <button
                  ref={switchTriggerRef}
                  type="button"
                  role="menuitem"
                  className="n-sidebar__accountMenuItem n-sidebar__accountMenuItem--submenu sq-pill"
                  onClick={() => setIsSwitchSubmenuOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={isSwitchSubmenuOpen}
                >
                  <IconArrowsExchange size={16} strokeWidth={1.5} />
                  <span className="n-sidebar__accountMenuLabel">Switch account</span>
                  <IconChevronDown size={16} strokeWidth={1.5} className={`n-sidebar__submenuChevron ${isSwitchSubmenuOpen ? 'is-open' : ''}`} />
                </button>
                {isSwitchSubmenuMounted && (
                  <div
                    ref={submenuRef}
                    role="menu"
                    aria-label="Switch account"
                    className={`n-sidebar__accountSubmenu n-sidebar__accountSubmenu--floating sq-border${isSwitchSubmenuClosing ? ' is-closing' : ''}`}
                  >
                    {switchableAccounts.map((account) => (
                      <div key={account.user.uuid} className="n-sidebar__accountSubmenuItem">
                        <button
                          type="button"
                          role="menuitem"
                          className="n-sidebar__accountSubmenuSwitch sq-pill"
                          onClick={() => {
                            onSwitchAccount?.(account.user.uuid);
                            closeAccountMenu();
                          }}
                        >
                          <Avatar username={account.user.username} avatarUrl={account.user.avatarUrl} size={22} />
                          <span className="n-sidebar__accountSubmenuName">{account.user.username}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="n-sidebar__accountSubmenuLogout"
                          aria-label={`Sign out ${account.user.username}`}
                          onClick={() => setAccountToLogout(account)}
                        >
                          <IconLogout size={15} strokeWidth={1.5} />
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
                  if (activeUserUuid) onLogoutAccount?.(activeUserUuid);
                  closeAccountMenu();
                }}
              >
                <IconLogout size={16} strokeWidth={1.5} />
                <span className="n-sidebar__accountMenuLabel">Log out</span>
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
    </aside>
  );
};

export default Sidebar;
