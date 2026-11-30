import React, { useId, useRef, useState } from 'react';
import './Sidebar.css';
import logo from '../../assets/logo.svg';
import { IconGauge, IconSettings, IconUser, IconDatabase, IconMapPin, IconPlaceholder, IconBan, IconUsers, IconUsersGroup, IconClipboardList, IconLogout, IconDeviceGamepad2, IconCoin, IconMessage, IconSparkle2, IconBell, IconPlugConnected, IconRadio, IconTerminal2, IconDots, IconSearch, IconChevronDown, IconChevronUp, IconLetterK, IconCommand } from '@tabler/icons-react';
import { UsernameDisplay } from '../common';
import { ConfirmDialog } from '../common/Dialog';
import { useTooltip } from '../../context';
import { useDismiss } from '../../hooks/useDismiss';
import { isStoredAccountExpired, type StoredAccount } from '../../lib/accounts';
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
};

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
  canUseAlertsAndWebhooks = false,
  credits = null,
  accounts = [],
  activeToken = null,
  onSwitchAccount,
  onLogoutAccount,
  unreadNotifications = 0,
  pinned = false,
  onOpenCommandPalette,
}) => {
  const teamTabs: Tab[] = isTeamMember
    ? [
        { id: 'team', name: 'Team' },
        ...(canUseAlertsAndWebhooks ? [{ id: 'integrations', name: 'Integrations' }] : []),
      ]
    : [];

  const monitorTabs = tabs.filter((tab) => ['overview', 'devices', 'queries', 'locations'].includes(tab.id));
  const assistantTabs = tabs.filter((tab) => tab.id === 'assistant');
  const leisureTabs = tabs.filter((tab) => ['games', 'radio'].includes(tab.id));
  const manageTabs = [...teamTabs, ...(isStaff ? staffTabs : [])];

  const navSections = [
    { id: 'monitor', title: 'Monitor', tabs: monitorTabs },
    { id: 'assistant', title: 'Assistant', tabs: assistantTabs },
    ...(manageTabs.length > 0 ? [{ id: 'manage', title: 'Manage', tabs: manageTabs }] : []),
    { id: 'leisure', title: 'Leisure', tabs: leisureTabs },
  ].filter((section) => section.tabs.length > 0);

  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [accountToLogout, setAccountToLogout] = useState<StoredAccount | null>(null);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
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
      </div>
      <button
        type="button"
        className="n-sidebar__search"
        onClick={onOpenCommandPalette}
        aria-label="Open command palette"
      >
        <IconSearch size={16} strokeWidth={1.75} />
        <span className="n-sidebar__search-label">Search</span>
        <span className="n-sidebar__search-shortcut" aria-hidden="true">
          {IS_MAC ? <IconCommand size={13} strokeWidth={1.75} /> : <span className="n-sidebar__search-key">Ctrl</span>}
          <IconLetterK size={13} strokeWidth={1.75} />
        </span>
      </button>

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
          navSections.map((section) => {
            const isCollapsed = Boolean(collapsedSections[section.id]);
            return (
              <div className="n-sidebar__section" key={section.id}>
                <button
                  type="button"
                  className="n-sidebar__section-toggle"
                  onClick={() => setCollapsedSections((prev) => ({ ...prev, [section.id]: !prev[section.id] }))}
                  aria-expanded={!isCollapsed}
                >
                  <span className="n-sidebar__section-title">{section.title}</span>
                  <span className="n-sidebar__section-chevron" aria-hidden="true">
                    {isCollapsed ? <IconChevronDown size={12} /> : <IconChevronUp size={12} />}
                  </span>
                </button>
                {!isCollapsed && section.tabs.map((t) => {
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
                })}
              </div>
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
            {[...monitorTabs, ...assistantTabs, ...manageTabs, ...leisureTabs].map((t) => (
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

      <div className="n-sidebar__spacer" />

      <button
        type="button"
        className={`n-sidebar__credits ${activeTab === 'credits' ? 'active' : ''}`}
        onClick={() => onChange('credits')}
        aria-label={credits ? `Credits: ${formatCredits(credits.available)} available` : 'Credits'}
        aria-current={activeTab === 'credits' ? 'page' : undefined}
        {...tooltipHandlers(credits ? `${formatCredits(credits.available)} credits available` : 'Credits')}
      >
        <span className="n-sidebar__creditsIcon" aria-hidden="true"><IconCoin size={18} strokeWidth={1.5} /></span>
        <span className="n-sidebar__creditsAmount">{credits ? formatCredits(credits.available) : '—'}</span>
        <span className="n-sidebar__creditsLabel">credits</span>
      </button>

      <div className="n-sidebar__bottom">
        <nav className="n-sidebar__bottomTabs" aria-label="Account tabs">
          <button
            className={`n-sidebar__menuItem ${activeTab === 'profile' ? 'active' : ''}`}
            type="button"
            onClick={() => onChange('profile')}
            aria-label="Profile"
            aria-current={activeTab === 'profile' ? 'page' : undefined}
            {...tooltipHandlers('Profile')}
          >
            <span className="n-sidebar__menuIcon" aria-hidden="true"><IconUser size={16} strokeWidth={1.5} /></span>
            <span className="n-sidebar__menuLabel">Profile</span>
          </button>
          <button
            className={`n-sidebar__menuItem ${activeTab === 'account-settings' || activeTab === 'settings' ? 'active' : ''}`}
            type="button"
            onClick={() => onChange('settings')}
            aria-label="Settings"
            aria-current={activeTab === 'settings' || activeTab === 'account-settings' ? 'page' : undefined}
            {...tooltipHandlers('Settings')}
          >
            <span className="n-sidebar__menuIcon" aria-hidden="true"><IconSettings size={16} strokeWidth={1.5} /></span>
            <span className="n-sidebar__menuLabel">Settings</span>
          </button>
          <button
            className={`n-sidebar__menuItem ${activeTab === 'notifications' ? 'active' : ''}`}
            type="button"
            onClick={() => onChange('notifications')}
            aria-label={notificationsLabel}
            aria-current={activeTab === 'notifications' ? 'page' : undefined}
            {...tooltipHandlers(notificationsLabel)}
          >
            <span className="n-sidebar__menuIcon" aria-hidden="true">
              <IconBell size={16} strokeWidth={1.5} />
              {unreadNotifications > 0 && <span className="n-sidebar__unreadDot" aria-hidden="true" />}
            </span>
            <span className="n-sidebar__menuLabel">{notificationsLabel}</span>
          </button>
        </nav>

        <div
          className="n-sidebar__accountDisplay n-sidebar__accountDisplay--clickable"
          ref={containerRef}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !isAccountMenuOpen) return;
            event.stopPropagation();
            setIsAccountMenuOpen(false);
            accountButtonRef.current?.focus();
          }}
        >
          <button
            ref={accountButtonRef}
            type="button"
            className="n-sidebar__accountButton"
            onClick={() => setIsAccountMenuOpen((open) => !open)}
            aria-expanded={isAccountMenuOpen}
            aria-controls={accountMenuId}
            aria-label={accountTooltip}
            {...tooltipHandlers(accountTooltip)}
          >
            <UsernameDisplay username={username} badges={badges} country={country ?? undefined} avatarUrl={avatarUrl} />
          </button>

          {isAccountMenuOpen && (
            <div
              className="n-sidebar__accountMenu"
              id={accountMenuId}
              role="group"
              aria-label="Signed-in accounts"
            >
              {accounts.filter((account) => !isStoredAccountExpired(account) && account.token !== activeToken).length === 0 && (
                <div className="n-sidebar__accountMenuItem n-sidebar__accountMenuItem--empty">
                  No other signed-in accounts
                </div>
              )}
              {accounts
                .filter((account) => !isStoredAccountExpired(account) && account.token !== activeToken)
                .map((account) => (
                <div key={account.user.uuid} className="n-sidebar__accountMenuItem">
                  <button
                    type="button"
                    className="n-sidebar__accountSwitch"
                    aria-label={`Switch to ${account.user.username}`}
                    onClick={() => {
                      onSwitchAccount?.(account.token);
                      setIsAccountMenuOpen(false);
                    }}
                  >
                    <span className="n-sidebar__accountName">{account.user.username}</span>
                  </button>
                  <button
                    type="button"
                    className="n-sidebar__accountLogout"
                    aria-label={`Sign out ${account.user.username}`}
                    onClick={() => setAccountToLogout(account)}
                  >
                    <IconLogout size={16} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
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
