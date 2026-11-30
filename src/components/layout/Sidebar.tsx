import React, { useId, useRef, useState } from 'react';
import './Sidebar.css';
import logo from '../../assets/logo.svg';
import { IconGauge, IconSettings, IconUser, IconDatabase, IconMapPin, IconPlaceholder, IconBan, IconUsers, IconUsersGroup, IconClipboardList, IconLogout, IconDeviceGamepad2, IconCoin, IconMessage, IconSparkle2, IconBell, IconPlugConnected, IconRadio, IconTerminal2, IconDots, IconSearch, IconChevronDown, IconLetterK, IconCommand, IconArrowsExchange, IconSelector } from '@tabler/icons-react';
import { UsernameDisplay } from '../common';
import { ConfirmDialog } from '../common/Dialog';
import { useTooltip } from '../../context';
import { useDismiss } from '../../hooks/useDismiss';
import { isStoredAccountExpired, type StoredAccount } from '../../lib/accounts';
import { toDate } from '../../lib/date';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { formatCredits } from '../../lib/credits';
import type { BadgeId, CreditBalance } from '@common/types';
import { preloadDashboardTab } from '../../lib/query/prefetch';

type Tab = { id: string; name: string };

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);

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
      return <IconSparkle2 size={18} />;
    case 'overview':
      return <IconGauge size={18} />;
    case 'devices':
      return <IconDatabase size={18} />;
    case 'queries':
      return <IconTerminal2 size={18} />;
    case 'locations':
      return <IconMapPin size={18} />;
    case 'games':
      return <IconDeviceGamepad2 size={18} />;
    case 'radio':
      return <IconRadio size={18} />;
    case 'users':
      return <IconUsers size={18} />;
    case 'appeals':
      return <IconMessage size={18} />;
    case 'team':
      return <IconUsersGroup size={18} />;
    case 'team-audit':
      return <IconClipboardList size={18} />;
    case 'integrations':
      return <IconPlugConnected size={18} />;
    case 'suspension':
      return <IconBan size={18} />;
    case 'appeal':
      return <IconMessage size={18} />;
    default:
      return <IconPlaceholder size={18} />;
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
  onOpenCommandPalette?: () => void;
  onOpenDevice?: (serial: number) => void;
  onOpenChat?: (id: string) => void;
  onOpenLocation?: (id: string) => void;
  chats?: Array<{ id: string; title: string; updatedAt: number }>;
};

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
  onOpenCommandPalette,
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
  const recentDevices = [...devices]
    .sort((a, b) => toDate(b.lastUploadAt ?? b.registeredAt).getTime() - toDate(a.lastUploadAt ?? a.registeredAt).getTime())
    .slice(0, 4);
  const recentChats = [...chats]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 4);

  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [accountToLogout, setAccountToLogout] = useState<StoredAccount | null>(null);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isSwitchSubmenuOpen, setIsSwitchSubmenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuId = useId();
  const { showTooltip, hideTooltip } = useTooltip();

  const accountTooltip = `Account menu for ${username}`;
  const notificationsLabel = unreadNotifications > 0
    ? `Notifications (${unreadNotifications})`
    : 'Notifications';

  // Icon-only controls keep tooltips while the sidebar is collapsed.
  const tooltipHandlers = (content: string) => {
    if (pinned) return {};

    return {
      onMouseEnter: (event: React.MouseEvent<HTMLElement>) => {
        showTooltip({ content, anchor: event.currentTarget.getBoundingClientRect(), anchorElement: event.currentTarget });
      },
      onFocus: (event: React.FocusEvent<HTMLElement>) => {
        showTooltip({ content, anchor: event.currentTarget.getBoundingClientRect(), anchorElement: event.currentTarget });
      },
      onMouseLeave: hideTooltip,
      onBlur: hideTooltip,
    };
  };

  useDismiss(containerRef, () => setIsAccountMenuOpen(false), {
    enabled: isAccountMenuOpen,
    escape: false,
  });

  const handleConfirmLogout = () => {
    const account = accountToLogout;
    setAccountToLogout(null);
    if (account) {
      onLogoutAccount?.(account.token);
    }
  };

  return (
    <aside
      className={`n-sidebar ${pinned ? 'n-sidebar--pinned' : 'n-sidebar--collapsed'} ${isAccountMenuOpen ? 'n-sidebar--menu-open' : ''}`}
      aria-label="Sidebar"
    >
      <div className="n-sidebar__top">
        <img src={logo} alt="Ayphr" className="n-sidebar__logo" />
        <h1 className="n-sidebar__title">Ayphr</h1>
        <button
          type="button"
          className="n-sidebar__search-hint"
          onClick={onOpenCommandPalette}
          aria-label="Open command palette"
        >
          <IconSearch size={14} strokeWidth={1.75} />
          <span className="n-sidebar__search-shortcut" aria-hidden="true">
            {IS_MAC ? <IconCommand size={12} strokeWidth={1.75} /> : <span className="n-sidebar__search-key">Ctrl</span>}
            <IconLetterK size={12} strokeWidth={1.75} />
          </span>
        </button>
      </div>

      <nav className="n-sidebar__tabs" aria-label="Primary">
        {isSuspended ? (
          <>
            <button
              className={`n-sidebar__tab ${activeTab === 'appeal' ? '' : 'active'}`}
              type="button"
              onClick={() => onChange('overview')}
              aria-label="Suspension"
              aria-current={activeTab !== 'appeal' ? 'page' : undefined}
              {...tooltipHandlers('Suspension')}
            >
              <span className="n-sidebar__icon" aria-hidden="true">{iconFor('suspension')}</span>
              <span className="n-sidebar__label">Suspension</span>
            </button>
            <button
              className={`n-sidebar__tab ${activeTab === 'appeal' ? 'active' : ''}`}
              type="button"
              onClick={() => onChange('appeal')}
              aria-label="Appeal"
              aria-current={activeTab === 'appeal' ? 'page' : undefined}
              {...tooltipHandlers('Appeal')}
            >
              <span className="n-sidebar__icon" aria-hidden="true">{iconFor('appeal')}</span>
              <span className="n-sidebar__label">Appeal</span>
            </button>
          </>
        ) : (
          primaryTabs.map((t) => {
            const tt = tooltipHandlers(t.name);
            return (
              <button
                key={t.id}
                className={`n-sidebar__tab ${activeTab === t.id ? 'active' : ''} ${t.id === 'assistant' ? 'n-sidebar__tab--iris' : ''}`}
                onClick={() => onChange(t.id)}
                type="button"
                aria-label={t.name}
                aria-current={activeTab === t.id ? 'page' : undefined}
                {...tt}
                onMouseEnter={(e) => { preloadDashboardTab(t.id); tt.onMouseEnter?.(e); }}
                onFocus={(e) => { preloadDashboardTab(t.id); tt.onFocus?.(e); }}
              >
                <span className="n-sidebar__icon" aria-hidden="true">{iconFor(t.id)}</span>
                <span className="n-sidebar__label">{t.name}</span>
              </button>
            );
          })
        )}
        <button
          type="button"
          className="n-sidebar__more"
          aria-label="More tabs"
          aria-expanded={isMoreOpen}
          onClick={() => setIsMoreOpen((open) => !open)}
        >
          <span className="n-sidebar__icon" aria-hidden="true"><IconDots size={18} /></span>
          <span className="n-sidebar__label">More</span>
        </button>
      </nav>
      {isMoreOpen && (
        <div className="n-sidebar__more-sheet" role="dialog" aria-label="All tabs">
          <div className="n-sidebar__more-backdrop" onClick={() => setIsMoreOpen(false)} />
          <div className="n-sidebar__more-panel">
            <button type="button" className="n-sidebar__more-close" onClick={() => setIsMoreOpen(false)} aria-label="Close more menu">Close</button>
            {primaryTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`n-sidebar__more-item ${activeTab === t.id ? 'is-active' : ''}`}
                onClick={() => { onChange(t.id); setIsMoreOpen(false); }}
              >
                <span className="n-sidebar__icon" aria-hidden="true">{iconFor(t.id)}</span>
                <span>{t.name}</span>
              </button>
            ))}
            <div className="n-sidebar__more-divider" />
            {[
              { id: 'profile', name: 'Profile' },
              { id: 'settings', name: 'Settings' },
              { id: 'notifications', name: 'Notifications' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`n-sidebar__more-item ${activeTab === t.id ? 'is-active' : ''}`}
                onClick={() => { onChange(t.id); setIsMoreOpen(false); }}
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
          <div className="n-sidebar__recent-title">Recent</div>
          {recentDevices.map((device) => (
            <button
              key={`device:${device.serial}`}
              type="button"
              className="n-sidebar__recent-item"
              onClick={() => onOpenDevice?.(device.serial)}
              title={device.name?.trim() || `Device ${device.serial}`}
            >
              <span className="n-sidebar__icon" aria-hidden="true"><IconDatabase size={16} /></span>
              <span className="n-sidebar__recent-label">{device.name?.trim() || `Device ${device.serial}`}</span>
            </button>
          ))}
          {recentChats.map((chat) => (
            <button
              key={`chat:${chat.id}`}
              type="button"
              className="n-sidebar__recent-item"
              onClick={() => onOpenChat?.(chat.id)}
              title={chat.title}
            >
              <span className="n-sidebar__icon" aria-hidden="true"><IconMessage size={16} /></span>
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
          className="n-sidebar__accountButton"
          onClick={() => {
            setIsAccountMenuOpen((open) => !open);
            if (isAccountMenuOpen) setIsSwitchSubmenuOpen(false);
          }}
          aria-expanded={isAccountMenuOpen}
          aria-controls={accountMenuId}
          aria-label={accountTooltip}
          {...tooltipHandlers(accountTooltip)}
        >
          <UsernameDisplay username={username} badges={badges} country={country ?? undefined} avatarUrl={avatarUrl} />
          <span className={`n-sidebar__accountChevron ${isAccountMenuOpen ? 'is-open' : ''}`} aria-hidden="true">
            <IconSelector size={16} strokeWidth={1.5} />
          </span>
        </button>

        {isAccountMenuOpen && (
          <div
            className="n-sidebar__accountMenu"
            id={accountMenuId}
            role="menu"
            aria-label="Account menu"
          >
            <div className="n-sidebar__accountMenuHeader">
              <span className="n-sidebar__accountAvatar">
                {avatarUrl ? <img src={avatarUrl} alt="" /> : <span>{username.charAt(0).toUpperCase()}</span>}
              </span>
              <div className="n-sidebar__accountMenuIdentity">
                <span className="n-sidebar__accountMenuName">{username}</span>
                {email && <span className="n-sidebar__accountMenuEmail">{email}</span>}
              </div>
            </div>

            <div className="n-sidebar__accountMenuSection">
              <button type="button" className="n-sidebar__accountMenuItem" onClick={() => { onChange('profile'); setIsAccountMenuOpen(false); }}>
                <IconUser size={16} strokeWidth={1.5} />
                <span>Profile</span>
              </button>
              <button type="button" className="n-sidebar__accountMenuItem" onClick={() => { onChange('settings'); setIsAccountMenuOpen(false); }}>
                <IconSettings size={16} strokeWidth={1.5} />
                <span>Settings</span>
              </button>
              <button type="button" className="n-sidebar__accountMenuItem" onClick={() => { onChange('notifications'); setIsAccountMenuOpen(false); }}>
                <IconBell size={16} strokeWidth={1.5} />
                <span>{notificationsLabel}</span>
                {unreadNotifications > 0 && <span className="n-sidebar__unreadDot" aria-hidden="true" />}
              </button>
              <button type="button" className="n-sidebar__accountMenuItem" onClick={() => { onChange('credits'); setIsAccountMenuOpen(false); }}>
                <IconCoin size={16} strokeWidth={1.5} />
                <span>Credits{credits ? ` · ${formatCredits(credits.available)}` : ''}</span>
              </button>
            </div>

            <div className="n-sidebar__accountMenuSection">
              <button
                type="button"
                className="n-sidebar__accountMenuItem n-sidebar__accountMenuItem--submenu"
                onClick={() => setIsSwitchSubmenuOpen((open) => !open)}
                aria-expanded={isSwitchSubmenuOpen}
              >
                <IconArrowsExchange size={16} strokeWidth={1.5} />
                <span>Switch account</span>
                <IconChevronDown size={14} className={`n-sidebar__submenuChevron ${isSwitchSubmenuOpen ? 'is-open' : ''}`} />
              </button>
              {isSwitchSubmenuOpen && (
                <div className="n-sidebar__accountSubmenu">
                  {accounts.filter((account) => !isStoredAccountExpired(account) && account.token !== activeToken).length === 0 ? (
                    <div className="n-sidebar__accountSubmenuEmpty">No other signed-in accounts</div>
                  ) : (
                    accounts
                      .filter((account) => !isStoredAccountExpired(account) && account.token !== activeToken)
                      .map((account) => (
                        <div key={account.user.uuid} className="n-sidebar__accountSubmenuItem">
                          <button
                            type="button"
                            className="n-sidebar__accountSubmenuSwitch"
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
                            className="n-sidebar__accountSubmenuLogout"
                            aria-label={`Sign out ${account.user.username}`}
                            onClick={() => setAccountToLogout(account)}
                          >
                            <IconLogout size={14} strokeWidth={1.5} />
                          </button>
                        </div>
                      ))
                  )}
                </div>
              )}
            </div>

            <div className="n-sidebar__accountMenuSection n-sidebar__accountMenuSection--bottom">
              <button
                type="button"
                className="n-sidebar__accountMenuItem n-sidebar__accountMenuItem--danger"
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
