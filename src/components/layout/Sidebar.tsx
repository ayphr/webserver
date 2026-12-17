import React, { useEffect, useId, useRef, useState } from 'react';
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
  IconDots,
  IconKeyboard,
  IconChevronDown,
  IconArrowsExchange,
  IconSearch,
  IconLayoutSidebar,
} from '@tabler/icons-react';
import { UsernameDisplay, Avatar } from '../common';
import { ConfirmDialog } from '../common/Dialog';

import { useDismiss } from '../../hooks/useDismiss';
import { isStoredAccountExpired, type StoredAccount } from '../../lib/accounts';
import { isDeviceOnline } from '../../lib/deviceActivity';
import { toDate } from '../../lib/date';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { formatCredits } from '../../lib/credits';
import type { BadgeId, CreditBalance } from '@common/types';
import { preloadDashboardTab } from '../../lib/query/prefetch';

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
    default:
      return <IconPlaceholder size={16} strokeWidth={1.5} />;
  }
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
  canUseAlertsAndWebhooks?: boolean;
  credits?: CreditBalance | null;
  accounts?: StoredAccount[];
  activeToken?: string | null;
  onSwitchAccount?: (token: string) => void;
  onLogoutAccount?: (token: string) => void;
  unreadNotifications?: number;
  pinned?: boolean;
  onTogglePinned?: () => void;
  onOpenSearch?: () => void;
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
  email,
  badges = [],
  country,
  avatarUrl,
  isSuspended = false,
  isStaff = false,
  isTeamMember = false,
  canUseAlertsAndWebhooks = false,
  credits = null,
  accounts = [],
  activeToken = null,
  onSwitchAccount,
  onLogoutAccount,
  unreadNotifications = 0,
  pinned = false,
  onTogglePinned,
  onOpenSearch,
  onOpenKeyboardShortcuts,
  onOpenDevice,
  onOpenChat,
  chats = [],
}) => {
  const teamTabs: Tab[] = isTeamMember
    ? [
        { id: 'team', name: 'Team' },
        ...(canUseAlertsAndWebhooks ? [{ id: 'integrations', name: 'Integrations' }] : []),
      ]
    : [];

  const allTabs = [...tabs, ...teamTabs, ...(isStaff ? staffTabs : [])];
  const orderedTabIds = ['overview', 'devices', 'queries', 'locations', 'assistant', 'team', 'integrations', 'users', 'appeals', 'games', 'radio'];
  const primaryTabs = orderedTabIds
    .map((id) => allTabs.find((tab) => tab.id === id))
    .filter((tab): tab is Tab => Boolean(tab));

  const devicesQuery = useDevicesMine();
  const devices = devicesQuery.data ?? [];
  const onlineCount = devices.filter(isDeviceOnline).length;
  const recentDevices = [...devices]
    .sort((a, b) => toDate(b.lastUploadAt ?? b.registeredAt).getTime() - toDate(a.lastUploadAt ?? a.registeredAt).getTime())
    .slice(0, 4);
  const recentChats = [...chats]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 2);

  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [accountToLogout, setAccountToLogout] = useState<StoredAccount | null>(null);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isSwitchSubmenuOpen, setIsSwitchSubmenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const moreDialogRef = useRef<HTMLDivElement>(null);
  const moreCloseButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuId = useId();
  const accountTooltip = `Account menu for ${username}`;
  const notificationsLabel = unreadNotifications > 0
    ? `Notifications (${unreadNotifications})`
    : 'Notifications';
  useDismiss(containerRef, () => setIsAccountMenuOpen(false), {
    enabled: isAccountMenuOpen,
    escape: false,
  });

  useEffect(() => {
    if (!isMoreOpen) return;

    const trigger = moreButtonRef.current;
    const frame = requestAnimationFrame(() => moreCloseButtonRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      trigger?.focus();
    };
  }, [isMoreOpen]);

  const handleMoreDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setIsMoreOpen(false);
      return;
    }

    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      moreDialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"])') ?? [],
    );
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleConfirmLogout = () => {
    const account = accountToLogout;
    setAccountToLogout(null);
    if (account) {
      onLogoutAccount?.(account.token);
    }
  };

  const triggerSearch = () => {
    if (onOpenSearch) {
      onOpenSearch();
      return;
    }
    const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform);
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: isMac,
      ctrlKey: !isMac,
      bubbles: true,
    }));
  };

  return (
    <aside
      className={`n-sidebar ${pinned ? 'n-sidebar--pinned' : 'n-sidebar--collapsed'} ${isAccountMenuOpen ? 'n-sidebar--menu-open' : ''}`}
      aria-label="Sidebar"
    >
      <div className="n-sidebar__top">
        <button
          type="button"
          className="n-sidebar__brand"
          onClick={() => {
            if (!pinned && onTogglePinned) {
              onTogglePinned();
              return;
            }
            onChange('overview');
          }}
          aria-label={!pinned ? 'Expand sidebar' : 'Ayphr overview'}
          title={!pinned ? 'Expand sidebar' : 'Ayphr overview'}
        >
          <span className="n-sidebar__brand-icon">
            <img src={logo} alt="" aria-hidden="true" className="n-sidebar__logo" />
            {!pinned && onTogglePinned && (
              <span className="n-sidebar__brand-expand" aria-hidden="true">
                <IconLayoutSidebar size={16} strokeWidth={1.5} />
              </span>
            )}
          </span>
          <span className="n-sidebar__title">Ayphr</span>
        </button>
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

      <button
        type="button"
        className="n-sidebar__search sq-border"
        onClick={triggerSearch}
        aria-label="Search commands and devices"
        title="Search"
      >
        <IconSearch size={16} strokeWidth={1.5} className="n-sidebar__search-icon" aria-hidden="true" />
        <span className="n-sidebar__search-label">Search</span>
        <span className="n-sidebar__search-kbd" aria-hidden="true">
          <kbd>⌘</kbd>
          <kbd>K</kbd>
        </span>
      </button>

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
                {t.id === 'devices' && devices.length > 0 && (
                  <span className="n-sidebar__count">{devices.length}</span>
                )}
              </button>
            );
          })
        )}
        <button
          ref={moreButtonRef}
          type="button"
          className="n-sidebar__more"
          aria-label="More tabs"
          aria-expanded={isMoreOpen}
          onClick={() => setIsMoreOpen((open) => !open)}
        >
          <span className="n-sidebar__icon" aria-hidden="true"><IconDots size={16} strokeWidth={1.5} /></span>
          <span className="n-sidebar__label">More</span>
        </button>
      </nav>

      {isMoreOpen && (
        <div
          ref={moreDialogRef}
          className="n-sidebar__more-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="All dashboard tabs"
          onKeyDown={handleMoreDialogKeyDown}
        >
          <button
            type="button"
            className="n-sidebar__more-backdrop"
            aria-label="Close all tabs menu"
            tabIndex={-1}
            onClick={() => setIsMoreOpen(false)}
          />
          <div className="n-sidebar__more-panel sq-border">
            <button
              ref={moreCloseButtonRef}
              type="button"
              className="n-sidebar__more-close"
              onClick={() => setIsMoreOpen(false)}
              aria-label="Close more menu"
            >
              Close
            </button>
            {primaryTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`n-sidebar__more-item sq-pill ${activeTab === t.id ? 'is-active' : ''}`}
                onClick={() => { onChange(t.id); setIsMoreOpen(false); }}
                aria-current={activeTab === t.id ? 'page' : undefined}
              >
                <span className="n-sidebar__icon" aria-hidden="true">{iconFor(t.id)}</span>
                <span>{t.name}</span>
              </button>
            ))}
            {[
              { id: 'profile', name: 'Profile' },
              { id: 'settings', name: 'Settings' },
              { id: 'notifications', name: 'Notifications' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`n-sidebar__more-item sq-pill ${activeTab === t.id ? 'is-active' : ''}`}
                onClick={() => { onChange(t.id); setIsMoreOpen(false); }}
                aria-current={activeTab === t.id ? 'page' : undefined}
              >
                <span className="n-sidebar__icon" aria-hidden="true">{iconFor(t.id)}</span>
                <span>{t.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {(recentDevices.length > 0 || recentChats.length > 0) && (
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
              const readingLabel = typeof temp === 'number' ? `${temp.toFixed(1)}°` : online ? 'Live' : 'Off';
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
      )}

      <div className="n-sidebar__spacer" />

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
            <div className="n-sidebar__accountMenuHeader">
              <span className="n-sidebar__accountAvatar">
                <Avatar username={username} avatarUrl={avatarUrl} size={28} />
              </span>
              <div className="n-sidebar__accountMenuIdentity">
                <span className="n-sidebar__accountMenuName">{username}</span>
                {email && <span className="n-sidebar__accountMenuEmail">{email}</span>}
              </div>
            </div>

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
            </div>

            {accounts.filter((account) => !isStoredAccountExpired(account) && account.token !== activeToken).length > 0 && (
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
                    {accounts
                      .filter((account) => !isStoredAccountExpired(account) && account.token !== activeToken)
                      .map((account) => (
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
    </aside>
  );
};

export default Sidebar;
