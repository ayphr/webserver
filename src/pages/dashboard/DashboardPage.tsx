import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { IconArrowLeft, IconBell, IconCheck, IconClock, IconDots, IconMenu2, IconX, IconSend, IconChevronDown, IconChevronUp, IconGavel, IconExternalLink, IconPlus } from '@tabler/icons-react';
import { api } from '../../lib/api';
import { realtimeStream } from '../../lib/realtimeStream';
import { getStoredAccounts, removeStoredAccount, updateStoredAccount } from '../../lib/accounts';
import { formatDisplayDate, toDate } from '../../lib/date';
import { EXTERNAL_URLS } from '../../lib/externalUrls';
import {
  DASHBOARD_TABS,
  dashboardPath,
  parseDashboardPath,
  type AutomationsSection,
  type DashboardTab,
  type DashboardTarget,
  type TeamSection,
} from '../../lib/dashboardRoutes';
import type { Appeal, AssistantVariant, AssistantSendShortcut, PublicSystemControls, RealtimeNotification } from '@common';
import { ASSISTANT_VARIANTS, getPlanFeaturesForUser, getPlanTier } from '@common';

import logo from '../../assets/logo.svg';
import { AppBanner, BulkActionBar, Checkbox, ProfileCard, Button, ConfirmDialog, ControlDisabledNotice, Pagination, ProgressBar, ErrorBoundary, KeyboardShortcutsDialog, useBulkSelection } from '../../components/common';
import { useAssistantState } from '../../components/assistant/useAssistantState';
import { NotificationToastStack } from '../../components/notifications';
import { AssistantMemoriesLoadingStatus, AssistantMemoriesSkeleton } from '../../components/assistant/AssistantMemoriesSkeleton';
import type { AssistantChatAction, AssistantRunActivity } from '../../components/assistant/types';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { Sidebar } from '../../components/layout';
import { SidebarCustomisePage } from '../../components/layout/SidebarCustomisePage';
import { loadSidebarPrefs, saveSidebarPrefs, type SidebarPrefs, type SidebarRecentWidgetId } from '../../components/layout/sidebarPrefs';
import { getAvailableSidebarTabs, sidebarIconFor } from '../../components/layout/sidebarTabs';
import { SessionsModal, PasskeysModal, ChangePasswordModal, ChangeEmailModal, ChangeUsernameModal } from '../../components/settings';
import { SettingsPanel } from '../../components/settings';
import { OverviewPanel } from '../../components/overview/OverviewPanel';
import type { AlertDraft } from '../../components/automations';
import { DashboardContentSkeleton, DashboardLoadingSkeleton } from './DashboardLoadingSkeleton';
import { useDashboardClock } from './useDashboardClock';
import { buildSettingsSections } from './dashboardSettings';
import { useDashboardUser } from './useDashboardUser';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useLocationsMine } from '../../lib/query/hooks/useLocations';
import { useTemperatureUnit } from '../../context';
import { useSeasonalTouches } from '../../hooks/useSeasonalTouches';
import { dismissServerError, reportServerError } from '../../lib/serverErrors';
import { STORAGE_KEYS, readStorage, writeStorage, removeStorage } from '../../lib/storage';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query/keys';
import { useNotificationsUnreadCount } from '../../lib/query/hooks/useNotifications';
import { preloadDashboardTab, registerDashboardPanelPreloads } from '../../lib/query/prefetch';
import { useSystemControls } from '../../lib/hooks/useSystemControls';
import { DASHBOARD_NAVIGATION_SHORTCUTS } from '../../components/common/keyboardShortcuts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- preload wrapper must accept any component props
function lazyWithPreload<T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  const Component = lazy(factory) as React.LazyExoticComponent<T> & { preload: () => Promise<{ default: T }> };
  Component.preload = factory;
  return Component;
}

const DevicesPanel = lazyWithPreload(() => import('../../components/devices').then((m) => ({ default: m.DevicesPanel })));
const ModellingPanel = lazyWithPreload(() => import('../../components/modelling').then((m) => ({ default: m.ModellingPanel })));
const QueriesPanel = lazyWithPreload(() => import('../../components/queries').then((m) => ({ default: m.QueriesPanel })));
const LocationsPanel = lazyWithPreload(() => import('../../components/locations').then((m) => ({ default: m.LocationsPanel })));
const NotificationsPanel = lazyWithPreload(() => import('../../components/notifications').then((m) => ({ default: m.NotificationsPanel })));
const CreditsPanel = lazyWithPreload(() => import('../../components/credits').then((m) => ({ default: m.CreditsPanel })));
const TeamPanel = lazyWithPreload(() => import('../../components/team/TeamPanel').then((m) => ({ default: m.TeamPanel })));
const AutomationsPanel = lazyWithPreload(() => import('../../components/automations').then((m) => ({ default: m.AutomationsPanel })));
const UsersPanel = lazyWithPreload(() => import('../../components/staff').then((m) => ({ default: m.UsersPanel })));
const ControlsPanel = lazyWithPreload(() => import('../../components/staff').then((m) => ({ default: m.ControlsPanel })));
const GamesPanel = lazyWithPreload(() => import('../../components/games/GamesPanel').then((m) => ({ default: m.GamesPanel })));
const RadioPanel = lazyWithPreload(() => import('../../components/radio/RadioPanel').then((m) => ({ default: m.RadioPanel })));
const AssistantInput = lazyWithPreload(() => import('../../components/assistant/AssistantInput').then((m) => ({ default: m.AssistantInput })));
const AssistantSidebar = lazyWithPreload(() => import('../../components/assistant/AssistantSidebar').then((m) => ({ default: m.AssistantSidebar })));
const AssistantMemoriesPanel = lazyWithPreload(() => import('../../components/assistant/AssistantMemoriesPanel').then((m) => ({ default: m.AssistantMemoriesPanel })));
import './DashboardPage.css';

function MemoriesSuspenseFallback({ onLoading }: { onLoading: (loading: boolean) => void }) {
  useEffect(() => {
    onLoading(true);
  }, [onLoading]);
  return <AssistantMemoriesSkeleton />;
}

function PunishmentCountdown({ endsAt, isPermanent }: Readonly<{ endsAt: Date | null; isPermanent: boolean }>) {
  const [timeLeft, setTimeLeft] = useState('');

  useEffect(() => {
    const update = () => {
      if (isPermanent) {
        setTimeLeft('Permanent');
        return;
      }

      const now = Date.now();
      const end = endsAt!.getTime();
      const diff = end - now;

      if (diff <= 0) {
        setTimeLeft('Expired');
        return;
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

      if (days > 0) {
        setTimeLeft(`${days}d ${hours}h`);
      } else if (hours > 0) {
        setTimeLeft(`${hours}h ${minutes}m`);
      } else {
        setTimeLeft(`${minutes}m`);
      }
    };

    update();
    const interval = setInterval(update, 60000); // Update every minute

    return () => clearInterval(interval);
  }, [endsAt, isPermanent]);

  return <span className="dashboard-page__countdown" aria-live="polite" aria-atomic="true">{timeLeft}</span>;
}

function getStoredDefaultTab(): DashboardTab {
  const stored = readStorage(STORAGE_KEYS.defaultTab, 'local');
  return DASHBOARD_TABS.find((tab) => tab === stored) ?? 'overview';
}

function getAcceptedInviteToken(): string | null {
  return readStorage(STORAGE_KEYS.acceptedInvite, 'session');
}

function setAcceptedInviteToken(token: string | null): void {
  try {
    if (token) writeStorage(STORAGE_KEYS.acceptedInvite, token, 'session');
    else removeStorage(STORAGE_KEYS.acceptedInvite, 'session');
  } catch {
    // Ignore storage restrictions; the in-memory ref still prevents duplicate accepts.
  }
}

type DashboardPanelProps = {
  title: string;
  description?: string;
  actions?: ReactNode;
  actionsRef?: (el: HTMLDivElement | null) => void;
  className?: string;
  children: ReactNode;
};

const DashboardPanel = ({ title, description, actions, actionsRef, className = '', children }: DashboardPanelProps) => (
  <section key={title} className={`dashboard-panel ${className}`}>
    <header className="dashboard-panel__header">
      <div className="dashboard-panel__header-text">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {(actions || actionsRef) && (
        <div ref={actionsRef} className="dashboard-panel__header-actions">{actions}</div>
      )}
    </header>
    <div className="dashboard-panel__content">{children}</div>
  </section>
);

type DashboardBannerProps = {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  isActionLoading?: boolean;
  onDismiss?: () => void;
};

const DashboardBanner = (props: DashboardBannerProps) => (
  <AppBanner {...props} variant="absolute" />
);

const APPEALS_PAGE_SIZE = 5;

export const DashboardPage = () => {
  const {
    user,
    credits,
    activeSuspension,
    accounts,
    isLoading,
    loadError,
    reload: load,
    setUser,
    setCredits,
    setActiveSuspension,
    setAccounts,
  } = useDashboardUser();
  const [isSuspensionDetailsOpen, setIsSuspensionDetailsOpen] = useState(false);
  const [existingAppeal, setExistingAppeal] = useState<Appeal | null>(null);
  const [appealText, setAppealText] = useState('');
  const [isSubmittingAppeal, setIsSubmittingAppeal] = useState(false);
  const [appealError, setAppealError] = useState<string | null>(null);
  const [staffAppeals, setStaffAppeals] = useState<Appeal[]>([]);
  const { controls: systemControls, isLoading: isSystemControlsLoading } = useSystemControls();
  const [appealsError, setAppealsError] = useState<string | null>(null);
  const [appealsRetry, setAppealsRetry] = useState(0);
  const [resolvingAppealId, setResolvingAppealId] = useState<string | null>(null);
  const [appealResolveErrors, setAppealResolveErrors] = useState<Record<string, string>>({});
  const [appealsPage, setAppealsPage] = useState(1);
  const appealsTotalPages = Math.max(1, Math.ceil(staffAppeals.length / APPEALS_PAGE_SIZE));
  const safeAppealsPage = Math.min(appealsPage, appealsTotalPages);
  const [isAppealsLoading, setIsAppealsLoading] = useState(false);
  const appealSelection = useBulkSelection<string>();
  const [bulkAppealAction, setBulkAppealAction] = useState<'lift' | 'deny' | 'delete' | null>(null);
  const [isBulkAppealsWorking, setIsBulkAppealsWorking] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef<HTMLElement>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const legacyTab = searchParams.get('tab');
  const inviteToken = searchParams.get('invite');
  const [isCustomisingSidebar, setIsCustomisingSidebar] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const [sidebarPrefs, setSidebarPrefs] = useState<SidebarPrefs>(loadSidebarPrefs);
  const [activeSidebarDragId, setActiveSidebarDragId] = useState<string | null>(null);
  const sidebarDndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const emptySensors = useSensors();

  const updateSidebarPrefs = (next: SidebarPrefs) => {
    setSidebarPrefs(next);
    saveSidebarPrefs(next);
  };

  useEffect(() => {
    if (!mobileNavOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileNavOpen(false);
        mobileMenuButtonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileNavOpen]);

  const isStaff = user?.role === 'staff';
  const isTeamMember = Boolean(user?.teamId);
  const devicesQuery = useDevicesMine();
  const locationsQuery = useLocationsMine();
  const planFeatures = user ? getPlanFeaturesForUser(user) : null;
  const devicesCount = devicesQuery.data?.length ?? 0;
  const locationsCount = locationsQuery.data?.length ?? 0;
  const maxDevices = planFeatures?.maxDevices ?? null;
  const maxLocations = planFeatures?.maxLocations ?? null;
  const atDeviceLimit = maxDevices !== null && devicesCount >= maxDevices;
  const atLocationLimit = maxLocations !== null && locationsCount >= maxLocations;
  const [defaultTab, setDefaultTab] = useState<DashboardTab>(getStoredDefaultTab);
  // A stored preference for a tab the account cannot open falls back to Overview.
  const preferredDefaultTab: DashboardTab = defaultTab === 'team' && !isTeamMember
    ? 'overview'
    : defaultTab === 'users' && !isStaff
      ? 'overview'
      : (defaultTab as DashboardTab);
  const dashboardRoute = useMemo(
    () => parseDashboardPath(location.pathname, legacyTab ?? preferredDefaultTab),
    [location.pathname, legacyTab, preferredDefaultTab],
  );
  const activePage = dashboardRoute.tab;
  const activeDevice = dashboardRoute.device;
  const routeChatId = dashboardRoute.assistant?.chatId ?? null;
  const assistantView = dashboardRoute.assistant?.view ?? null;
  const isAssistantMemoriesView = activePage === 'assistant' && assistantView === 'memories';
  const [isMemoriesLoading, setIsMemoriesLoading] = useState(false);

  useEffect(() => {
    if (!isAssistantMemoriesView) setIsMemoriesLoading(false);
  }, [isAssistantMemoriesView]);

  const isEditingProfile = dashboardRoute.profileEdit === true;
  const activeGame = dashboardRoute.game ?? null;
  const staffUserRoute = dashboardRoute.staffUser ?? null;
  const [isLiftingPunishment, setIsLiftingPunishment] = useState(false);
  const [isSessionsOpen, setIsSessionsOpen] = useState(false);
  const [isPasskeysOpen, setIsPasskeysOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isChangeEmailOpen, setIsChangeEmailOpen] = useState(false);
  const [isChangeUsernameOpen, setIsChangeUsernameOpen] = useState(false);
  const [createLocationToken, setCreateLocationToken] = useState(0);
  const [devicesHeaderActionsEl, setDevicesHeaderActionsEl] = useState<HTMLDivElement | null>(null);
  const [searchFocusToken, setSearchFocusToken] = useState(0);
  const [isKeyboardShortcutsOpen, setIsKeyboardShortcutsOpen] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(true);
  const { unit: temperatureUnit, setUnit: setTemperatureUnitPref } = useTemperatureUnit();
  const { enabled: seasonalTouchesEnabled, setEnabled: setSeasonalTouchesPref } = useSeasonalTouches();
  const assistant = useAssistantState();
  const [chatAction, setChatAction] = useState<AssistantChatAction | null>(null);
  const [assistantActivities, setAssistantActivities] = useState<Map<string, AssistantRunActivity>>(
    () => new Map(),
  );
  const handleAssistantActivityChange = useCallback(
    (chatId: string, activity: AssistantRunActivity | null) => {
      setAssistantActivities((current) => {
        const next = new Map(current);
        if (activity) next.set(chatId, activity);
        else next.delete(chatId);
        return next;
      });
    },
    [],
  );
  const [isAssistantSidebarOpen, setIsAssistantSidebarOpen] = useState(
    () => typeof window !== 'undefined' && !window.matchMedia('(max-width: 768px)').matches,
  );
  const chatActionTokenRef = useRef(0);
  const [alertDraft, setAlertDraft] = useState<AlertDraft | null>(null);
  const [queryDraftSeed, setQueryDraftSeed] = useState<{ serials: number[]; query?: string; token: number } | null>(null);
  const queryClient = useQueryClient();
  const unreadQuery = useNotificationsUnreadCount({ enabled: Boolean(user?.uuid) });
  const unreadNotifications = unreadQuery.data ?? 0;
  const setUnreadNotifications = useCallback(
    (value: number | ((current: number) => number)) => {
      queryClient.setQueryData<number>(queryKeys.notificationsUnread(), (prev = 0) =>
        typeof value === 'function' ? value(prev) : value,
      );
    },
    [queryClient],
  );
  const [notificationToasts, setNotificationToasts] = useState<RealtimeNotification[]>([]);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [dismissedInviteError, setDismissedInviteError] = useState<string | null>(null);
  const [inviteRetry, setInviteRetry] = useState(0);
  const [isAcceptingInvite, setIsAcceptingInvite] = useState(false);
  const acceptedInviteRef = useRef<string | null>(null);
  const { error: assistantError, retry: retryAssistant } = assistant;
  useEffect(() => {
    if (!assistantError) {
      dismissServerError('iris-sync-error');
      return;
    }
    reportServerError({
      id: 'iris-sync-error',
      title: 'Iris could not save changes',
      message: assistantError,
      actionLabel: 'Retry',
      onAction: () => retryAssistant(),
    });
  }, [assistantError, retryAssistant]);
  const [punishmentToRemove, setPunishmentToRemove] = useState<{ id: string; label: string } | null>(null);
  const [appealToDelete, setAppealToDelete] = useState<{ id: string; label: string } | null>(null);

  const dismissNotificationToast = useCallback((id: string) => {
    setNotificationToasts((current) => current.filter((notification) => notification.id !== id));
  }, []);

  const openNotificationToast = useCallback(
    (notification: RealtimeNotification) => {
      dismissNotificationToast(notification.id);
      navigate('/dashboard/notifications');
    },
    [dismissNotificationToast, navigate],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    registerDashboardPanelPreloads({
      assistant: AssistantInput,
      devices: DevicesPanel,
      modelling: ModellingPanel,
      queries: QueriesPanel,
      locations: LocationsPanel,
      notifications: NotificationsPanel,
      credits: CreditsPanel,
      team: TeamPanel,
      automations: AutomationsPanel,
      users: UsersPanel,
      controls: ControlsPanel,
      games: GamesPanel,
      radio: RadioPanel,
    });
  }, []);

  useEffect(() => {
    const preload = () => {
      ['assistant', 'devices', 'locations', 'notifications', 'credits', 'team'].forEach(preloadDashboardTab);
    };
    const id = globalThis.requestIdleCallback?.(preload);
    const timeout = globalThis.setTimeout(preload, 1200);
    return () => {
      if (id !== undefined) globalThis.cancelIdleCallback?.(id);
      globalThis.clearTimeout(timeout);
    };
  }, []);

  const unreadPollUserId = user?.uuid;
  useEffect(() => {
    if (!unreadPollUserId) {
      setNotificationToasts([]);
      return;
    }

    const release = realtimeStream.retain();
    const unsubNotification = realtimeStream.onNotification((notification) => {
      setUnreadNotifications((count) => count + 1);
      setNotificationToasts((current) =>
        [notification, ...current.filter((item) => item.id !== notification.id)].slice(0, 4),
      );
    });
    const unsubPolicy = realtimeStream.onPolicyPublished((event) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.policies() });
      const hasMaterial = event.policies.some((p) => p.material);
      if (!hasMaterial && event.policies.length > 0) {
        const toast: RealtimeNotification = {
          id: `policy-${event.publishedAt}`,
          type: 'system',
          title: 'Policies updated',
          message: 'Our Refund & Shipping Policy has been updated.',
          link: '/policies/refunds',
          createdAt: event.publishedAt,
        };
        setNotificationToasts((current) =>
          [toast, ...current.filter((item) => item.id !== toast.id)].slice(0, 4),
        );
      }
    });
    const unsubSystemControls = realtimeStream.onSystemControlsUpdated((event) => {
      queryClient.setQueryData<PublicSystemControls>(queryKeys.systemControls(), event.controls);
    });
    return () => {
      unsubNotification();
      unsubPolicy();
      unsubSystemControls();
      release();
    };
  }, [unreadPollUserId, setUnreadNotifications, queryClient]);



  // Each tab shares one scroll container; start new views at the top.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    if (!activeSuspension) {
      setExistingAppeal(null);
      return;
    }
    let active = true;
    api.punishments.getAppeal(activeSuspension.id)
      .then((appeal) => { if (active) setExistingAppeal(appeal); })
      .catch(() => { if (active) setExistingAppeal(null); });
    return () => { active = false; };
  }, [activeSuspension]);

  useEffect(() => {
    if (activePage !== 'appeals' || !isStaff) return;
    let active = true;
    setIsAppealsLoading(true);
    setAppealsError(null);
    api.staff.appeals.list()
      .then((appeals) => { if (active) setStaffAppeals(appeals); })
      .catch((err) => {
        if (active) setAppealsError(err instanceof Error ? err.message : 'Failed to load appeals');
      })
      .finally(() => { if (active) setIsAppealsLoading(false); });
    return () => { active = false; };
  }, [activePage, isStaff, user, appealsRetry]);

  useEffect(() => {
    if (appealsPage > appealsTotalPages) {
      setAppealsPage(appealsTotalPages);
    }
  }, [appealsPage, appealsTotalPages]);

  useEffect(() => {
    if (!inviteToken || !user) return;
    let cancelled = false;
    (async () => {
      setIsAcceptingInvite(true);
      setInviteError(null);
      try {
        // A refresh-only retry must not accept the same token a second time.
        if (acceptedInviteRef.current !== inviteToken && getAcceptedInviteToken() !== inviteToken) {
          await api.teams.acceptInvite(inviteToken);
          if (cancelled) return;
          acceptedInviteRef.current = inviteToken;
          setAcceptedInviteToken(inviteToken);
        }
        api.users.invalidateMe();
        const userData = await api.users.me();
        if (cancelled) return;
        setUser(userData.user);
        setCredits(userData.credits);
        setActiveSuspension(userData.activeSuspension);
        // Only a fully successful accept/refresh clears the deep link; failures keep it for retry.
        setAcceptedInviteToken(null);
        acceptedInviteRef.current = null;
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete('invite');
          return next;
        }, { replace: true });
      } catch (err) {
        if (!cancelled) {
          setInviteError(
            err instanceof Error
              ? err.message
              : acceptedInviteRef.current === inviteToken
                ? 'Failed to refresh your account after joining the team'
                : 'Failed to accept team invite',
          );
        }
      } finally {
        if (!cancelled) setIsAcceptingInvite(false);
      }
    })();
    return () => { cancelled = true; };
  }, [searchParams, setSearchParams, user, inviteToken, inviteRetry, setUser, setCredits, setActiveSuspension]);

  const now = useDashboardClock();
  const isSuspended = activeSuspension !== null;
  const suspensionProgress = useMemo(() => {
    if (!activeSuspension?.endsAt) return null;
    const start = toDate(activeSuspension.issuedAt).getTime();
    const end = toDate(activeSuspension.endsAt).getTime();
    const span = end - start;
    if (!Number.isFinite(span) || span <= 0) return null;
    return Math.min(100, Math.max(0, ((now - start) / span) * 100));
  }, [activeSuspension, now]);
  const isTeamManager = user?.teamRole === 'manager';
  const canUseAlertsAndWebhooks = user ? getPlanFeaturesForUser(user).alertsAndWebhooks : false;

  const handleSelfPunishment = async () => {
    // Refresh user data to get the updated suspension status.
    try {
      const userData = await api.users.me();
      setUser(userData.user);
      setCredits(userData.credits);
      setActiveSuspension(userData.activeSuspension);
      changeTab('overview');
    } catch (err) {
      console.error('Failed to refresh user data after punishment:', err);
    }
  };

  const handleLiftSuspension = async () => {
    if (!activeSuspension) return;

    setIsLiftingPunishment(true);
    try {
      await api.staff.punishments.lift(activeSuspension.id);
      setActiveSuspension(null);
      changeTab('overview');
    } catch (err) {
      console.error('Failed to lift suspension:', err);
    } finally {
      setIsLiftingPunishment(false);
    }
  };

  const handleSubmitAppeal = async () => {
    if (!activeSuspension || !appealText.trim()) return;
    setIsSubmittingAppeal(true);
    setAppealError(null);
    try {
      await api.punishments.submitAppeal(activeSuspension.id, appealText.trim());
      const appeal = await api.punishments.getAppeal(activeSuspension.id);
      setExistingAppeal(appeal);
      setAppealText('');
    } catch (err) {
      setAppealError(err instanceof Error ? err.message : 'Failed to submit appeal');
    } finally {
      setIsSubmittingAppeal(false);
    }
  };

  const handleResolveStaffAppeal = async (appealId: string, decision: 'lift' | 'deny') => {
    setResolvingAppealId(appealId);
    setAppealResolveErrors((prev) => {
      const next = { ...prev };
      delete next[appealId];
      return next;
    });
    try {
      await api.staff.appeals.resolve(appealId, decision);
      setStaffAppeals((prev) => prev.filter((a) => a.id !== appealId));
      void queryClient.invalidateQueries({ queryKey: queryKeys.staffAppeals() });
    } catch (err) {
      setAppealResolveErrors((prev) => ({
        ...prev,
        [appealId]: err instanceof Error ? err.message : 'Failed to resolve appeal',
      }));
    } finally {
      setResolvingAppealId(null);
    }
  };

  const handleDeleteStaffAppeal = async (appealId: string) => {
    setResolvingAppealId(appealId);
    setAppealResolveErrors((prev) => {
      const next = { ...prev };
      delete next[appealId];
      return next;
    });
    try {
      await api.staff.appeals.delete(appealId);
      setStaffAppeals((prev) => prev.filter((a) => a.id !== appealId));
      void queryClient.invalidateQueries({ queryKey: queryKeys.staffAppeals() });
    } catch (err) {
      setAppealResolveErrors((prev) => ({
        ...prev,
        [appealId]: err instanceof Error ? err.message : 'Failed to delete appeal',
      }));
    } finally {
      setResolvingAppealId(null);
    }
  };

  const visibleAppeals = staffAppeals.slice(
    (safeAppealsPage - 1) * APPEALS_PAGE_SIZE,
    safeAppealsPage * APPEALS_PAGE_SIZE,
  );
  const visibleAppealIds = visibleAppeals.map((appeal) => appeal.id);
  const allVisibleAppealsSelected = visibleAppealIds.length > 0 && visibleAppealIds.every((id) => appealSelection.isSelected(id));

  const handleBulkAppealAction = async () => {
    const action = bulkAppealAction;
    const ids = Array.from(appealSelection.selectedIds);
    if (!action || ids.length === 0) return;
    setIsBulkAppealsWorking(true);
    setAppealsError(null);
    const results = await Promise.allSettled(
      ids.map((id) => (
        action === 'delete'
          ? api.staff.appeals.delete(id)
          : api.staff.appeals.resolve(id, action)
      )),
    );
    const succeeded = new Set(ids.filter((_, index) => results[index]?.status === 'fulfilled'));
    const failed = ids.filter((_, index) => results[index]?.status === 'rejected');
    if (succeeded.size > 0) {
      setStaffAppeals((prev) => prev.filter((appeal) => !succeeded.has(appeal.id)));
      void queryClient.invalidateQueries({ queryKey: queryKeys.staffAppeals() });
    }
    if (failed.length > 0) {
      appealSelection.setSelectedIds(new Set(failed));
      setAppealsError(`Failed to process ${failed.length} of ${ids.length} appeals`);
    } else {
      appealSelection.clear();
    }
    setBulkAppealAction(null);
    setIsBulkAppealsWorking(false);
  };

  const retryInvite = () => {
    setInviteError(null);
    setDismissedInviteError(null);
    setInviteRetry((value) => value + 1);
  };

  // Dismiss only hides the failure; the token stays in the URL so a reload can retry.
  const dismissInvite = () => setDismissedInviteError(inviteError);

  const handleSwitchAccount = async (userUuid: string) => {
    try {
      await api.auth.switchAccount(userUuid);
      api.users.invalidateMe();
      const userData = await api.users.me();
      setUser(userData.user);
      setCredits(userData.credits);
      setActiveSuspension(userData.activeSuspension);
      updateStoredAccount(userData.user);
      setAccounts(getStoredAccounts());
    } catch {
      removeStoredAccount(userUuid);
      setAccounts(getStoredAccounts());
      const remaining = getStoredAccounts();
      if (remaining.length > 0) {
        await handleSwitchAccount(remaining[0].user.uuid);
      } else {
        await navigate('/auth', { replace: true });
      }
    }
  };

  const handleLogoutAccount = async (userUuid: string) => {
    const activeUuid = user?.uuid ?? null;
    if (activeUuid && userUuid !== activeUuid) {
      try {
        await api.auth.switchAccount(userUuid);
      } catch {
        removeStoredAccount(userUuid);
        setAccounts(getStoredAccounts());
        return;
      }
    }
    try {
      const result = await api.auth.logout();
      setAccounts(getStoredAccounts());
      if (result.switchedToUserUuid) {
        if (activeUuid && userUuid !== activeUuid) {
          await handleSwitchAccount(activeUuid);
        } else {
          await handleSwitchAccount(result.switchedToUserUuid);
        }
      } else {
        await navigate('/auth', { replace: true });
      }
    } catch {
      removeStoredAccount(userUuid);
      setAccounts(getStoredAccounts());
      const remaining = getStoredAccounts();
      if (remaining.length > 0) {
        await handleSwitchAccount(remaining[0].user.uuid);
      } else {
        await navigate('/auth', { replace: true });
      }
    }
  };

  const navigateToDashboard = useCallback((value: string | DashboardTarget, options?: { replace?: boolean }) => {
    const target: DashboardTarget = typeof value === 'string'
      ? (() => {
          // Accept the old `?tab=` ids and internal aliases everywhere.
          const parsed = parseDashboardPath('/dashboard', value);
          return {
            tab: parsed.tab,
            ...(parsed.section ? { section: parsed.section } : {}),
            ...(parsed.device ? { device: parsed.device } : {}),
            ...(parsed.location ? { location: parsed.location } : {}),
            ...(parsed.assistant ? { assistant: parsed.assistant } : {}),
          };
        })()
      : value;

    const targetPath = dashboardPath(target);

    const params = new URLSearchParams(searchParams);
    params.delete('tab');
    const query = params.toString();
    navigate(`${targetPath}${query ? `?${query}` : ''}`, { replace: options?.replace ?? false });
  }, [navigate, searchParams]);

  const changeTab = navigateToDashboard;

  useEffect(() => {
    let awaitingNavigationKey = false;
    let sequenceTimeout: ReturnType<typeof setTimeout> | undefined;
    const clearNavigationSequence = () => {
      awaitingNavigationKey = false;
      if (sequenceTimeout) clearTimeout(sequenceTimeout);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing) return;

      const target = event.target;
      const isEditable = target instanceof HTMLElement
        && (target.isContentEditable
          || target.matches('input, textarea, select, [role="textbox"], [role="combobox"]'));
      const hasOverlay = document.querySelector('[role="dialog"], [role="menu"], [aria-modal="true"]') !== null;
      if (isEditable || hasOverlay) {
        clearNavigationSequence();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSidebarPinned(true);
        setSearchFocusToken((token) => token + 1);
        return;
      }

      if (event.key === '?' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setIsKeyboardShortcutsOpen(true);
        return;
      }

      if (awaitingNavigationKey) {
        clearNavigationSequence();
        const shortcut = DASHBOARD_NAVIGATION_SHORTCUTS.find(
          (item) => item.key === event.key.toLowerCase(),
        );
        if (shortcut) {
          event.preventDefault();
          changeTab(shortcut.tab);
        }
        return;
      }

      if (event.key.toLowerCase() === 'g' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        awaitingNavigationKey = true;
        sequenceTimeout = setTimeout(clearNavigationSequence, 1000);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      clearNavigationSequence();
    };
  }, [changeTab]);

  const handleSidebarNewChat = () => {
    assistant.selectChat(null);
    chatActionTokenRef.current += 1;
    setChatAction({ type: 'new', token: chatActionTokenRef.current });
    navigateToDashboard({ tab: 'assistant' });
  };

  const handleSidebarOpenChat = (id: string) => {
    navigateToDashboard({ tab: 'assistant', assistant: { chatId: id } });
  };

  const handleSidebarDeleteChat = (id: string) => {
    const wasActive = assistant.state.activeChatId === id;
    assistant.deleteChat(id);
    if (wasActive) {
      chatActionTokenRef.current += 1;
      setChatAction({ type: 'new', token: chatActionTokenRef.current });
      navigateToDashboard({ tab: 'assistant' }, { replace: true });
    }
  };

  const pendingChatIdRef = useRef<string | null>(null);

  const handleChatCreated = (chatId: string) => {
    pendingChatIdRef.current = chatId;
    navigateToDashboard({ tab: 'assistant', assistant: { chatId } }, { replace: true });
  };

  const openDevice = (serial: number) => {
    navigateToDashboard({ tab: 'devices', device: { serial } });
  };

  // Normalize legacy `?tab=` links and unknown paths to canonical dashboard URLs.
  useEffect(() => {
    const params = new URLSearchParams(searchParams);
    params.delete('tab');
    const query = params.toString();
    const next = `${dashboardRoute.canonicalPath}${query ? `?${query}` : ''}`;
    if (next !== `${location.pathname}${location.search}`) {
      navigate(next, { replace: true });
    }
  }, [dashboardRoute.canonicalPath, location.pathname, location.search, navigate, searchParams]);

  // The URL is the source of truth for which chat is open. Deep links, browser
  // back/forward and sidebar clicks all converge here before reaching the UI.
  useEffect(() => {
    if (isLoading || assistant.isLoading || activePage !== 'assistant') return;

    if (assistantView === 'memories') {
      if (assistant.state.activeChatId !== null) {
        assistant.selectChat(null);
      }
      return;
    }

    if (routeChatId && pendingChatIdRef.current === routeChatId) {
      pendingChatIdRef.current = null;
    }

    if (!routeChatId) {
      // A chat created by sending the first message wins over a stale new-chat URL.
      if (assistant.state.activeChatId && pendingChatIdRef.current === assistant.state.activeChatId) {
        pendingChatIdRef.current = null;
        return;
      }
      if (assistant.state.activeChatId !== null) {
        assistant.selectChat(null);
        chatActionTokenRef.current += 1;
        setChatAction({ type: 'new', token: chatActionTokenRef.current });
      }
      return;
    }

    if (!assistant.state.chats.some((chat) => chat.id === routeChatId)) {
      navigate('/dashboard/assistant', { replace: true });
      return;
    }

    if (assistant.state.activeChatId !== routeChatId) {
      const chat = assistant.state.chats.find((item) => item.id === routeChatId);
      assistant.selectChat(routeChatId, chat?.mode ?? assistant.state.activeMode);
      chatActionTokenRef.current += 1;
      setChatAction({ type: 'open', token: chatActionTokenRef.current, chatId: routeChatId });
    }
  }, [activePage, assistant, assistantView, isLoading, navigate, routeChatId]);

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 768px)');
    const handleChange = (event: MediaQueryListEvent) => setIsAssistantSidebarOpen(!event.matches);
    mobile.addEventListener('change', handleChange);
    return () => mobile.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    // On mobile the chat list is an overlay; opening a chat reveals the conversation.
    if (window.matchMedia('(max-width: 768px)').matches) {
      setIsAssistantSidebarOpen(false);
    }
  }, [routeChatId]);

  useEffect(() => {
    if (!isLoading && user && (activePage === 'users' || activePage === 'controls') && user.role !== 'staff') {
      navigateToDashboard('overview', { replace: true });
    }
  }, [isLoading, user, activePage, navigateToDashboard]);

  const setDefaultTabPref = (value: string) => {
    const next = DASHBOARD_TABS.find((tab) => tab === value) ?? 'overview';
    setDefaultTab(next);
    writeStorage(STORAGE_KEYS.defaultTab, next, 'local');
  };

  const assistantVariant = assistant.preferences.defaultVariant;
  const assistantSendShortcut = assistant.preferences.sendShortcut;
  const chatRetentionDays = assistant.preferences.chatRetentionDays ?? 0;
  const piiRedactionEnabled = assistant.preferences.piiRedactionEnabled ?? true;

  const updateAssistantPreferences = assistant.updatePreferences;
  const setAssistantVariantPref = useCallback(
    (value: AssistantVariant) => updateAssistantPreferences({ defaultVariant: value }),
    [updateAssistantPreferences],
  );

  const setAssistantSendShortcutPref = useCallback(
    (value: AssistantSendShortcut) => updateAssistantPreferences({ sendShortcut: value }),
    [updateAssistantPreferences],
  );

  const setChatRetentionDaysPref = useCallback(
    (value: number) => updateAssistantPreferences({ chatRetentionDays: value }),
    [updateAssistantPreferences],
  );

  const setPiiRedactionPref = useCallback(
    (value: boolean) => updateAssistantPreferences({ piiRedactionEnabled: value }),
    [updateAssistantPreferences],
  );

  const availableAssistantVariants = useMemo(
    () => (user ? getPlanFeaturesForUser(user).availableAssistantVariants : ASSISTANT_VARIANTS),
    [user],
  );

  const effectiveAssistantVariant = availableAssistantVariants.includes(assistantVariant)
    ? assistantVariant
    : availableAssistantVariants.includes('standard')
      ? 'standard'
      : (availableAssistantVariants[0] ?? 'lite');

  const settingsSections = useMemo(
    () =>
      buildSettingsSections({
        user,
        credits,
        defaultTab,
        effectiveDefaultTab: preferredDefaultTab,
        setDefaultTabPref,
        temperatureUnit,
        setTemperatureUnitPref,
        seasonalTouchesEnabled,
        setSeasonalTouchesPref,
        assistantVariant: effectiveAssistantVariant,
        setAssistantVariantPref,
        availableAssistantVariants,
        assistantSendShortcut,
        setAssistantSendShortcutPref,
        chatRetentionDays,
        setChatRetentionDaysPref,
        piiRedactionEnabled,
        setPiiRedactionPref,
        isStaff,
        isTeamMember,
        now,
        navigate,
        setIsSessionsOpen,
        setIsPasskeysOpen,
        setIsChangePasswordOpen,
        setIsChangeEmailOpen,
        setIsChangeUsernameOpen,
      }),
    [credits, defaultTab, preferredDefaultTab, temperatureUnit, setTemperatureUnitPref, seasonalTouchesEnabled, setSeasonalTouchesPref, effectiveAssistantVariant, setAssistantVariantPref, availableAssistantVariants, assistantSendShortcut, setAssistantSendShortcutPref, chatRetentionDays, setChatRetentionDaysPref, piiRedactionEnabled, setPiiRedactionPref, navigate, isStaff, isTeamMember, user, now],
  );

  if (isLoading) {
    return <DashboardLoadingSkeleton activeTab={activePage} />;
  }

  if (!user) {
    return (
      <div className={`dashboard-layout`}>
        <a className="sr-only skip-link" href="#main-content">Skip to content</a>
        <header className="dashboard-mobile-header">
          <div className="dashboard-mobile-header__left">
            <button
              ref={mobileMenuButtonRef}
              type="button"
              className="dashboard-mobile-header__menuBtn sq-pill"
              aria-expanded={mobileNavOpen}
              aria-controls="dashboard-mobile-sidebar"
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <IconMenu2 size={20} strokeWidth={1.6} aria-hidden="true" />
            </button>
            <img src={logo} alt="" className="dashboard-mobile-header__logo" />
            <span className="dashboard-mobile-header__title">Dashboard</span>
          </div>
        </header>
        {mobileNavOpen && (
          <div
            className="dashboard-mobile-backdrop"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
        )}
        <Sidebar
          id="dashboard-mobile-sidebar"
          activeTab={activePage}
          onChange={(tab) => {
            setMobileNavOpen(false);
            changeTab(tab);
          }}
          username="guest"
          isTeamMember={isTeamMember}
          canUseAlertsAndWebhooks={canUseAlertsAndWebhooks}
          pinned={sidebarPinned}
          onTogglePinned={() => setSidebarPinned((value) => !value)}
          searchFocusToken={searchFocusToken}
          onRequestExpand={() => setSidebarPinned(true)}
          credits={credits}
          onOpenKeyboardShortcuts={() => setIsKeyboardShortcutsOpen(true)}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
        <main className="dashboard-main" id="main-content" ref={mainRef} tabIndex={-1}>
          <ErrorBoundary>
            <DashboardPanel title="Dashboard">
              <p>Could not load user profile.</p>
              {loadError && <p className="dashboard-page__error" role="alert">{loadError}</p>}
              <Button variant="primary" onClick={() => void load()}>Retry</Button>
            </DashboardPanel>
          </ErrorBoundary>
        </main>
        <KeyboardShortcutsDialog
          isOpen={isKeyboardShortcutsOpen}
          onClose={() => setIsKeyboardShortcutsOpen(false)}
          sendShortcut={assistantSendShortcut}
        />
      </div>
    );
  }

  const availableSidebarTabs = getAvailableSidebarTabs({
    isTeamMember,
    canUseAlertsAndWebhooks,
    isStaff,
  });

  const handleSidebarDragStart = (event: DragStartEvent) => {
    setActiveSidebarDragId(String(event.active.id));
  };

  const handleSidebarDragEnd = (event: DragEndEvent) => {
    setActiveSidebarDragId(null);
    const { active, over } = event;
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId === overId) return;

    const visibleTabIds = sidebarPrefs.tabOrder.filter(
      (id) => availableSidebarTabs.some((t) => t.id === id) && !sidebarPrefs.hiddenTabs.includes(id),
    );

    // 1. Tab dragged from store onto sidebar
    if (activeId.startsWith('store-tab:')) {
      const tabId = activeId.slice('store-tab:'.length);
      if (overId !== 'sidebar-tabs' && !overId.startsWith('sidebar-tab:')) return;

      const nextHidden = sidebarPrefs.hiddenTabs.filter((id) => id !== tabId);
      let nextOrder = sidebarPrefs.tabOrder.filter((id) => id !== tabId);
      if (overId.startsWith('sidebar-tab:')) {
        const targetTabId = overId.slice('sidebar-tab:'.length);
        const targetIdx = nextOrder.indexOf(targetTabId);
        if (targetIdx >= 0) {
          nextOrder = [...nextOrder.slice(0, targetIdx), tabId, ...nextOrder.slice(targetIdx)];
        } else {
          nextOrder.push(tabId);
        }
      } else {
        nextOrder.push(tabId);
      }
      updateSidebarPrefs({ ...sidebarPrefs, tabOrder: nextOrder, hiddenTabs: nextHidden });
      return;
    }

    // 2. Tab dragged on sidebar (reorder or drag off to store)
    if (activeId.startsWith('sidebar-tab:')) {
      const tabId = activeId.slice('sidebar-tab:'.length);
      if (overId === 'widget-store') {
        if (visibleTabIds.length <= 1) return;
        if (!sidebarPrefs.hiddenTabs.includes(tabId)) {
          updateSidebarPrefs({
            ...sidebarPrefs,
            hiddenTabs: [...sidebarPrefs.hiddenTabs, tabId],
          });
        }
        return;
      }
      if (overId.startsWith('sidebar-tab:')) {
        const targetTabId = overId.slice('sidebar-tab:'.length);
        const oldIndex = sidebarPrefs.tabOrder.indexOf(tabId);
        const newIndex = sidebarPrefs.tabOrder.indexOf(targetTabId);
        if (oldIndex >= 0 && newIndex >= 0) {
          updateSidebarPrefs({
            ...sidebarPrefs,
            tabOrder: arrayMove(sidebarPrefs.tabOrder, oldIndex, newIndex),
          });
        }
      }
      return;
    }

    // 3. Activity widget dragged from store onto sidebar
    if (activeId.startsWith('store-widget:')) {
      const widgetId = activeId.slice('store-widget:'.length) as SidebarRecentWidgetId;
      if (overId !== 'sidebar-widgets' && !overId.startsWith('sidebar-widget:')) return;

      const nextOrder: SidebarRecentWidgetId[] = overId.startsWith('sidebar-widget:')
        ? [widgetId, ...sidebarPrefs.recentOrder.filter((w) => w !== widgetId)]
        : sidebarPrefs.recentOrder;

      updateSidebarPrefs({
        ...sidebarPrefs,
        showRecentActivity: true,
        recentOrder: nextOrder,
        showRecentDevices: widgetId === 'devices' ? true : sidebarPrefs.showRecentDevices,
        showRecentChats: widgetId === 'chats' ? true : sidebarPrefs.showRecentChats,
      });
      return;
    }

    // 4. Activity widget dragged on sidebar (reorder or drag off to store)
    if (activeId.startsWith('sidebar-widget:')) {
      const widgetId = activeId.slice('sidebar-widget:'.length) as SidebarRecentWidgetId;
      if (overId === 'widget-store') {
        updateSidebarPrefs({
          ...sidebarPrefs,
          showRecentDevices: widgetId === 'devices' ? false : sidebarPrefs.showRecentDevices,
          showRecentChats: widgetId === 'chats' ? false : sidebarPrefs.showRecentChats,
        });
        return;
      }
      if (overId.startsWith('sidebar-widget:')) {
        const targetWidgetId = overId.slice('sidebar-widget:'.length) as SidebarRecentWidgetId;
        const oldIndex = sidebarPrefs.recentOrder.indexOf(widgetId);
        const newIndex = sidebarPrefs.recentOrder.indexOf(targetWidgetId);
        if (oldIndex >= 0 && newIndex >= 0) {
          updateSidebarPrefs({
            ...sidebarPrefs,
            recentOrder: arrayMove(sidebarPrefs.recentOrder, oldIndex, newIndex),
          });
        }
      }
    }
  };

  const MOBILE_PAGE_LABELS: Record<string, string> = {
    overview: 'Overview',
    devices: 'Devices',
    modelling: 'Modelling',
    queries: 'Queries',
    locations: 'Locations',
    games: 'Games',
    radio: 'Radio',
    assistant: 'Iris',
    profile: 'Profile',
    settings: 'Settings',
    notifications: 'Notifications',
    credits: 'Credits',
    users: 'Users',
    team: 'Team',
    automations: 'Automations',
    integrations: 'Integrations',
    appeal: 'Appeal',
    appeals: 'Appeals',
    controls: 'Controls',
  };
  const mobileHeaderTitle = isCustomisingSidebar
    ? 'Customise sidebar'
    : (MOBILE_PAGE_LABELS[activePage] ?? 'Dashboard');

  return (
    <div className={`dashboard-layout`}>
      <a className="sr-only skip-link" href="#main-content">Skip to content</a>
      <header className="dashboard-mobile-header">
        <div className="dashboard-mobile-header__left">
          <button
            ref={mobileMenuButtonRef}
            type="button"
            className="dashboard-mobile-header__menuBtn sq-pill"
            aria-expanded={mobileNavOpen}
            aria-controls="dashboard-mobile-sidebar"
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <IconMenu2 size={20} strokeWidth={1.6} aria-hidden="true" />
          </button>
          <img src={logo} alt="" className="dashboard-mobile-header__logo" />
          <span className="dashboard-mobile-header__title">{mobileHeaderTitle}</span>
        </div>
        <button
          type="button"
          className="dashboard-mobile-header__notifBtn sq-pill"
          aria-label={
            unreadNotifications > 0
              ? `Notifications (${unreadNotifications} unread)`
              : 'Notifications'
          }
          onClick={() => {
            setMobileNavOpen(false);
            changeTab('notifications');
          }}
        >
          <IconBell size={19} strokeWidth={1.6} aria-hidden="true" />
          {unreadNotifications > 0 && (
            <span className="dashboard-mobile-header__notifBadge" aria-hidden="true">
              {unreadNotifications > 99 ? '99+' : unreadNotifications}
            </span>
          )}
        </button>
      </header>
      {mobileNavOpen && (
        <div
          className="dashboard-mobile-backdrop"
          aria-hidden="true"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <DndContext
        sensors={isCustomisingSidebar ? sidebarDndSensors : emptySensors}
        collisionDetection={closestCenter}
        onDragStart={handleSidebarDragStart}
        onDragEnd={handleSidebarDragEnd}
        onDragCancel={() => setActiveSidebarDragId(null)}
      >
        <Sidebar
          id="dashboard-mobile-sidebar"
          activeTab={activePage}
          onChange={(tab) => {
            setMobileNavOpen(false);
            changeTab(tab);
          }}
          username={user.username}
          email={user.email}
          badges={user.badges}
          country={user.country}
          avatarUrl={user.avatarUrl}
          isSuspended={isSuspended}
          isStaff={isStaff}
          isTeamMember={isTeamMember}
          teamId={user.teamId}
          canUseAlertsAndWebhooks={canUseAlertsAndWebhooks}
          pinned={sidebarPinned}
          onTogglePinned={() => setSidebarPinned((value) => !value)}
          searchFocusToken={searchFocusToken}
          onRequestExpand={() => setSidebarPinned(true)}
          credits={credits}
          accounts={accounts}
          activeUserUuid={user?.uuid ?? null}
          onSwitchAccount={handleSwitchAccount}
          onLogoutAccount={handleLogoutAccount}
          unreadNotifications={unreadNotifications}
          onOpenKeyboardShortcuts={() => setIsKeyboardShortcutsOpen(true)}
          onOpenDevice={(serial) => {
            setMobileNavOpen(false);
            openDevice(serial);
          }}
          onOpenLocation={(id) => {
            setMobileNavOpen(false);
            navigateToDashboard({ tab: 'locations', location: { id } });
          }}
          onOpenChat={(chatId) => {
            setMobileNavOpen(false);
            handleSidebarOpenChat(chatId);
          }}
          chats={assistant.state.chats.map((chat) => ({ id: chat.id, title: chat.title, updatedAt: chat.updatedAt }))}
          isCustomising={isCustomisingSidebar}
          onStartCustomising={() => {
            setMobileNavOpen(false);
            setSidebarPinned(true);
            setIsCustomisingSidebar(true);
          }}
          sidebarPrefs={sidebarPrefs}
          onSidebarPrefsChange={updateSidebarPrefs}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
        <main
          className={`dashboard-main${!isCustomisingSidebar && activePage === 'assistant' && !isSystemControlsLoading && systemControls.irisEnabled ? ' dashboard-main--assistant' : ''}`}
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
        >
        {isCustomisingSidebar ? (
          <SidebarCustomisePage
            availableTabs={availableSidebarTabs}
            prefs={sidebarPrefs}
            onChange={updateSidebarPrefs}
            onDone={() => setIsCustomisingSidebar(false)}
          />
        ) : (
          <>
        {(activePage === 'assistant' || activePage === 'queries') && (
          <h1 className="sr-only">
            {activePage === 'queries'
              ? 'Queries'
              : isAssistantMemoriesView
                ? 'Memories'
                : 'Iris Assistant'}
          </h1>
        )}
        <AssistantMemoriesLoadingStatus loading={isMemoriesLoading} />
        <ErrorBoundary>
        {inviteToken && inviteError && dismissedInviteError !== inviteError && (
          <DashboardBanner
            title="Could not accept team invite"
            message={inviteError}
            actionLabel="Try again"
            onAction={retryInvite}
            isActionLoading={isAcceptingInvite}
            onDismiss={dismissInvite}
          />
        )}
        {systemControls.globalServiceSuspension && !isStaff ? (
          <ControlDisabledNotice
            fullPage
            title="Service temporarily suspended"
            description="Ayphr is currently paused for maintenance. Non-staff access is temporarily unavailable — please check back soon."
            updatedAt={systemControls.updatedAt}
            actionLabel="Sign out"
            onAction={() => void handleLogoutAccount(user.uuid)}
          />
        ) : isSuspended && activePage !== 'profile' && activePage !== 'settings' && activePage !== 'credits' && activePage !== 'appeal' && activePage !== 'notifications' ? (
          <DashboardPanel title="Account Suspended" description="You are currently under a suspension">
            <div className="dashboard-page__suspension-card">
              <div className="dashboard-page__suspension-card__header">
                <span className="dashboard-page__suspension-card__countdown">
                  <PunishmentCountdown
                    endsAt={activeSuspension.endsAt}
                    isPermanent={activeSuspension.endsAt === null}
                  />
                </span>
                <span className="dashboard-page__suspension-card__countdown-label">remaining</span>
              </div>
              <div className="dashboard-page__suspension-card__reason">
                <span className="dashboard-page__suspension-card__label">Reason</span>
                <p className="dashboard-page__suspension-card__reason-text">{activeSuspension.reason}</p>
              </div>
              {suspensionProgress !== null && (
                <div className="dashboard-page__suspension-card__progress">
                  <div className="dashboard-page__suspension-card__progress-bar">
                    <ProgressBar value={suspensionProgress} color="var(--status-error)" />
                  </div>
                  <span className="dashboard-page__suspension-card__progress-label">{Math.round(suspensionProgress)}% elapsed</span>
                </div>
              )}
              <button
                type="button"
                className="dashboard-page__suspension-card__toggle"
                onClick={() => setIsSuspensionDetailsOpen((open) => !open)}
                aria-expanded={isSuspensionDetailsOpen}
                aria-controls="suspension-details"
              >
                {isSuspensionDetailsOpen ? 'Hide details' : 'More info'}
                {isSuspensionDetailsOpen ? <IconChevronUp size={14} aria-hidden="true" /> : <IconChevronDown size={14} aria-hidden="true" />}
              </button>
              <div
                className={`dashboard-page__suspension-card__meta-collapse${isSuspensionDetailsOpen ? ' is-open' : ''}`}
                id="suspension-details"
                aria-hidden={!isSuspensionDetailsOpen}
              >
                <div className="dashboard-page__suspension-card__meta">
                  <div>
                    <span className="dashboard-page__suspension-card__label">Issued by</span>
                    <span className="dashboard-page__suspension-card__value">{activeSuspension.issuedByUsername}</span>
                  </div>
                  <div>
                    <span className="dashboard-page__suspension-card__label">Issued</span>
                    <span className="dashboard-page__suspension-card__value">{formatDisplayDate(activeSuspension.issuedAt)}</span>
                  </div>
                  <div>
                    <span className="dashboard-page__suspension-card__label">Ends</span>
                    <span className="dashboard-page__suspension-card__value">
                      {activeSuspension.endsAt ? formatDisplayDate(activeSuspension.endsAt) : 'Permanent'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
            {isStaff && (
              <Button
                onClick={() => setPunishmentToRemove({ id: activeSuspension.id, label: 'this suspension' })}
                isLoading={isLiftingPunishment}
                disabled={isLiftingPunishment}
                variant="danger"
                className="dashboard-page__lift-button"
              >
                Lift Suspension
              </Button>
            )}
          </DashboardPanel>
        ) : (
          <>
            {activePage === 'assistant' && isSystemControlsLoading && (
              <DashboardContentSkeleton />
            )}
            {activePage === 'assistant' && !isSystemControlsLoading && !systemControls.irisEnabled && (
              <DashboardPanel title="Iris" description="AI assistant for your devices and telemetry" className="dashboard-panel--wide">
                <ControlDisabledNotice
                  title="Iris is currently disabled"
                  description="Iris assistant usage has been temporarily disabled by staff. Your chats and memories are safe and will return once Iris is re-enabled."
                  updatedAt={systemControls.updatedAt}
                  staffHint={isStaff}
                  onManageControls={() => changeTab('controls')}
                />
              </DashboardPanel>
            )}
            {activePage === 'assistant' && !isSystemControlsLoading && systemControls.irisEnabled && (
              <Suspense fallback={<DashboardContentSkeleton />}>
                <div className="dashboard-assistant">
                  <div
                    id="assistant-chat-list"
                    className={`dashboard-assistant__sidebar-slot${isAssistantSidebarOpen ? ' dashboard-assistant__sidebar-slot--open' : ''}`}
                  >
                    <button
                      type="button"
                      className="dashboard-assistant__sidebar-backdrop"
                      aria-label="Close chat list"
                      onClick={() => setIsAssistantSidebarOpen(false)}
                    />
                    <AssistantSidebar
                      folders={assistant.state.folders}
                      chats={assistant.state.chats}
                      activities={assistantActivities}
                      activeChatId={assistant.state.activeChatId}
                      isAssistantView
                      isMemoriesView={isAssistantMemoriesView}
                      onNewChat={handleSidebarNewChat}
                      onOpenMemories={() => navigateToDashboard({ tab: 'assistant', assistant: { view: 'memories' } })}
                      onOpenChat={handleSidebarOpenChat}
                      onRenameFolder={assistant.renameFolder}
                      onDeleteFolder={assistant.deleteFolder}
                      onRenameChat={assistant.renameChat}
                      onDeleteChat={handleSidebarDeleteChat}
                      onReorderFolders={assistant.reorderFolders}
                      onReorderChat={assistant.reorderChat}
                      onMoveChat={assistant.moveChat}
                    />
                  </div>
                  {isAssistantMemoriesView ? (
                    <Suspense fallback={<MemoriesSuspenseFallback onLoading={setIsMemoriesLoading} />}>
                      <AssistantMemoriesPanel onLoadingChange={setIsMemoriesLoading} />
                    </Suspense>
                  ) : (
                    <AssistantInput
                      availableVariants={availableAssistantVariants}
                      username={user.username}
                      userCountry={user.country}
                      defaultVariant={effectiveAssistantVariant}
                      sendShortcut={assistantSendShortcut}
                      assistant={assistant}
                      activity={
                        assistant.state.activeChatId
                          ? assistantActivities.get(assistant.state.activeChatId)
                          : undefined
                      }
                      onRunActivityChange={handleAssistantActivityChange}
                      chatAction={chatAction}
                      onChatCreated={handleChatCreated}
                      onToggleSidebar={() => setIsAssistantSidebarOpen((open) => !open)}
                      isSidebarOpen={isAssistantSidebarOpen}
                      suggestionsEnabled={getPlanTier(user) !== 'free'}
                    />
                  )}
                </div>
              </Suspense>
            )}

            {activePage === 'overview' && (
              <section key="overview" className="dashboard-panel dashboard-panel--overview" aria-label="Overview">
                <OverviewPanel
                  credits={credits}
                  onNavigate={changeTab}
                  onDeviceNavigate={openDevice}
                />
              </section>
            )}

            {activePage === 'devices' && (
              <DashboardPanel
                title="Devices"
                description="Ayphr devices registered to your account"
                className="dashboard-panel--devices"
                actionsRef={activeDevice ? setDevicesHeaderActionsEl : undefined}
                actions={!activeDevice ? (
                  <>
                    {maxDevices !== null && (
                      <span className="dashboard-panel__limit">
                        Devices: {devicesCount} / {maxDevices.toLocaleString()}
                        {atDeviceLimit && <span className="dashboard-panel__limit-warning"> · Limit reached</span>}
                      </span>
                    )}
                    <Button
                      variant="primary"
                      onClick={() => window.open(EXTERNAL_URLS.link, '_blank', 'noopener,noreferrer')}
                    >
                      <IconExternalLink aria-hidden="true" size={16} strokeWidth={1.75} />
                      Add device
                    </Button>
                  </>
                ) : undefined}
              >
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <DevicesPanel
                    activeDevice={activeDevice ?? null}
                    onNavigate={navigateToDashboard}
                    credits={credits}
                    onCreditsChange={setCredits}
                    headerActionsEl={devicesHeaderActionsEl}
                  />
                </Suspense>
              </DashboardPanel>
            )}

            {activePage === 'modelling' && (
              <DashboardPanel
                title="Modelling"
                description="Run forecasts, compare what-if scenarios, inspect model weights, and evaluate psychrometric metrics"
                className="dashboard-panel--full"
              >
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <ModellingPanel
                    locked={!(planFeatures?.forecasts ?? false)}
                    maxRetentionDays={planFeatures?.dataRetentionDays ?? 30}
                    onNavigate={changeTab}
                    onCreateAlert={(draft) => {
                      setAlertDraft(draft);
                      navigateToDashboard({ tab: 'automations' });
                    }}
                  />
                </Suspense>
              </DashboardPanel>
            )}

            {activePage === 'queries' && !systemControls.queriesEnabled && (
              <DashboardPanel title="Queries" description="Run SQL queries across your device telemetry" className="dashboard-panel--wide">
                <ControlDisabledNotice
                  title="Queries are currently disabled"
                  description="SQL queries and query assistance have been temporarily disabled by staff. Your devices and telemetry data are unaffected."
                  updatedAt={systemControls.updatedAt}
                  staffHint={isStaff}
                  onManageControls={() => changeTab('controls')}
                />
              </DashboardPanel>
            )}
            {activePage === 'queries' && systemControls.queriesEnabled && (
              <Suspense fallback={<DashboardContentSkeleton />}>
                <QueriesPanel
                  user={user}
                  credits={credits}
                  onCreditsChange={setCredits}
                  onNavigate={changeTab}
                  initialDraftSeed={queryDraftSeed}
                  onConsumeDraftSeed={() => setQueryDraftSeed(null)}
                  onSaveAsAlert={(draft) => {
                    setAlertDraft(draft);
                    navigateToDashboard({ tab: 'automations' });
                  }}
                />
              </Suspense>
            )}

            {activePage === 'locations' && (
              <DashboardPanel
                title="Locations"
                description="Group your devices into locations"
                className="dashboard-panel--wide"
                actions={!dashboardRoute.location ? (
                  <>
                    {maxLocations !== null && (
                      <span className="dashboard-panel__limit">
                        Locations: {locationsCount} / {maxLocations.toLocaleString()}
                        {atLocationLimit && <span className="dashboard-panel__limit-warning"> · Limit reached</span>}
                      </span>
                    )}
                    <Button
                      variant="primary"
                      onClick={() => setCreateLocationToken((value) => value + 1)}
                    >
                      <IconPlus aria-hidden="true" size={16} strokeWidth={1.75} />
                      Create location
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => navigateToDashboard({ tab: 'locations' })}
                  >
                    <IconArrowLeft aria-hidden="true" size={16} strokeWidth={1.75} />
                    Back
                  </Button>
                )}
              >
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <LocationsPanel
                    onDeviceNavigate={openDevice}
                    onNavigate={navigateToDashboard}
                    onQueryLocation={(serials, locationName) => {
                      setQueryDraftSeed({
                        serials,
                        query: `-- Location: ${locationName}\nSELECT timestamp, temperature, humidity, airPressure\nFROM data\nORDER BY timestamp DESC\nLIMIT 100`,
                        token: Date.now(),
                      });
                      navigateToDashboard({ tab: 'queries' });
                    }}
                    onCreateAlertForLocation={(serials, locationName) => {
                      setAlertDraft({
                        serial: serials[0],
                        name: `${locationName} alert`,
                        query: 'SELECT * FROM data WHERE temperature > 30 LIMIT 1',
                      });
                      navigateToDashboard({ tab: 'automations' });
                    }}
                    locationRoute={dashboardRoute.location ?? null}
                    createLocationToken={createLocationToken}
                  />
                </Suspense>
              </DashboardPanel>
            )}

            {activePage === 'profile' && (
              <DashboardPanel
                title="Profile"
                description="Your profile information"
                className="dashboard-panel--wide"
              >
                <ProfileCard
                  userUuid={user.uuid}
                  viewerUuid={user.uuid}
                  viewerRole={user.role}
                  canEditProfile
                  isEditing={isEditingProfile}
                  onEditingChange={(editing) => navigateToDashboard({
                    tab: 'profile',
                    ...(editing ? { profileEdit: true } : {}),
                  })}
                  onPunishSelf={handleSelfPunishment}
                />
              </DashboardPanel>
            )}

            {activePage === 'settings' && (
              <DashboardPanel
                title="Settings"
                description="Manage your account, sessions, and preferences"
                className="dashboard-panel--wide"
              >
                <SettingsPanel
                  sections={settingsSections}
                  defaultTab={dashboardRoute.section}
                  onTabChange={(section) => navigateToDashboard({ tab: 'settings', section })}
                />
              </DashboardPanel>
            )}

            {activePage === 'notifications' && (
              <DashboardPanel
                title="Notifications"
                description="Updates about your account, team, and security"
                className="dashboard-panel--wide"
              >
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <NotificationsPanel
                    onNavigate={changeTab}
                    onUnreadChange={setUnreadNotifications}
                  />
                </Suspense>
              </DashboardPanel>
            )}

            {activePage === 'credits' && (
              <DashboardPanel
                title="Credits"
                description="Your monthly allowance, additional credits, and held credits"
                className="dashboard-panel--wide"
              >
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <CreditsPanel key={user.uuid} initialCredits={credits} onCreditsChange={setCredits} userUuid={user.uuid} />
                </Suspense>
              </DashboardPanel>
            )}

            {activePage === 'users' && isStaff && (
              <DashboardPanel
                title="Users"
                description="Search and manage Ayphr users"
                className="dashboard-panel--full"
              >
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <UsersPanel
                    routeUser={staffUserRoute}
                    onRouteUserChange={(staffUser) => navigateToDashboard({
                      tab: 'users',
                      ...(staffUser ? { staffUser } : {}),
                    })}
                  />
                </Suspense>
              </DashboardPanel>
            )}

            {activePage === 'team' && isTeamMember && (
              <DashboardPanel title="Team" description="Manage your team members" className="dashboard-panel--wide">
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <TeamPanel
                    isManager={isTeamManager}
                    userUuid={user?.uuid}
                    initialTab={dashboardRoute.section as TeamSection | undefined}
                    onTabChange={(section) => navigateToDashboard({ tab: 'team', section })}
                  />
                </Suspense>
              </DashboardPanel>
            )}

            {activePage === 'automations' && (
              <DashboardPanel
                title="Automations"
                description="Device alerts, Iris schedules, and delivery integrations."
                className="dashboard-panel--wide"
              >
                {!systemControls.automationsEnabled ? (
                  <ControlDisabledNotice
                    title="Automations are currently disabled"
                    description="Alerts, Iris Automations, and Integrations have been temporarily disabled by staff. All alert rules are paused and will not fire until automations are re-enabled."
                    updatedAt={systemControls.updatedAt}
                    staffHint={isStaff}
                    onManageControls={() => changeTab('controls')}
                  />
                ) : (
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <AutomationsPanel
                    activeTab={(dashboardRoute.section as AutomationsSection | undefined) ?? 'rules'}
                    onTabChange={(section) => navigateToDashboard({ tab: 'automations', section })}
                    isTeamMember={isTeamMember}
                    isTeamManager={isTeamManager}
                    canUseAlertsAndWebhooks={canUseAlertsAndWebhooks}
                    onNavigateCredits={() => changeTab('credits')}
                    initialAlertDraft={alertDraft}
                    onConsumeAlertDraft={() => setAlertDraft(null)}
                  />
                </Suspense>
                )}
              </DashboardPanel>
            )}

            {activePage === 'games' && (
              <DashboardPanel
                title="Games"
                description="Take a break with a few small games"
                className="dashboard-panel--full dashboard-panel--centered"
              >
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <GamesPanel
                    activeGame={activeGame}
                    onGameChange={(game) => navigateToDashboard({
                      tab: 'games',
                      ...(game ? { game } : {}),
                    })}
                  />
                </Suspense>
              </DashboardPanel>
            )}

            {activePage === 'radio' && (
              <DashboardPanel
                title="Radio"
                description="A little quiet company while you work"
                className="dashboard-panel--full dashboard-panel--centered"
              >
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <RadioPanel />
                </Suspense>
              </DashboardPanel>
            )}

            {activePage === 'appeal' && isSuspended && (
              <DashboardPanel title="Appeal suspension" description="You may submit one appeal per suspension" className="dashboard-panel--wide">
                {existingAppeal ? (
                  <div className="dashboard-page__appeal-status">
                    <div className="dashboard-page__appeal-tracker" data-status={existingAppeal.status}>
                      <div className="dashboard-page__appeal-step dashboard-page__appeal-step--done">
                        <span className="dashboard-page__appeal-step-icon"><IconSend size={14} aria-hidden="true" /></span>
                        <span className="dashboard-page__appeal-step-label">Submitted</span>
                      </div>
                      <div className="dashboard-page__appeal-step-line" />
                      <div className={`dashboard-page__appeal-step ${existingAppeal.status === 'pending' ? 'dashboard-page__appeal-step--active' : 'dashboard-page__appeal-step--done'}`}>
                        <span className="dashboard-page__appeal-step-icon"><IconClock size={14} aria-hidden="true" /></span>
                        <span className="dashboard-page__appeal-step-label">Under review</span>
                      </div>
                      <div className="dashboard-page__appeal-step-line" />
                      <div className={`dashboard-page__appeal-step ${existingAppeal.status === 'pending' ? 'dashboard-page__appeal-step--pending' : existingAppeal.status === 'accepted' ? 'dashboard-page__appeal-step--success' : 'dashboard-page__appeal-step--danger'}`}>
                        <span className="dashboard-page__appeal-step-icon">
                            {existingAppeal.status === 'accepted' ? <IconCheck size={14} aria-hidden="true" /> : existingAppeal.status === 'denied' ? <IconX size={14} aria-hidden="true" /> : <IconGavel size={14} aria-hidden="true" />}
                        </span>
                        <span className="dashboard-page__appeal-step-label">
                          {existingAppeal.status === 'accepted' ? 'Accepted' : existingAppeal.status === 'denied' ? 'Denied' : 'Decision'}
                        </span>
                      </div>
                    </div>
                    <p className="dashboard-page__appeal-status-text">
                      {existingAppeal.status === 'pending' && 'Your appeal is being reviewed by staff.'}
                      {existingAppeal.status === 'accepted' && 'Your appeal was accepted and the suspension was lifted.'}
                      {existingAppeal.status === 'denied' && 'Your appeal was denied.'}
                    </p>
                  </div>
                ) : (
                  <div className="dashboard-page__appeal">
                    <label className="dashboard-page__appeal-label" htmlFor="appeal-reason">
                      Reason for appeal
                    </label>
                    <textarea
                      id="appeal-reason"
                      className="dashboard-page__appeal-textarea"
                      value={appealText}
                      onChange={(e) => setAppealText(e.target.value)}
                      rows={6}
                      placeholder="Explain why your suspension should be lifted..."
                      aria-invalid={Boolean(appealError)}
                      aria-describedby={appealError ? 'appeal-error' : undefined}
                    />
                    {appealError && <p className="dashboard-page__error" id="appeal-error" role="alert">{appealError}</p>}
                    <Button className="dashboard-page__appeal-submit" onClick={() => void handleSubmitAppeal()} isLoading={isSubmittingAppeal} disabled={isSubmittingAppeal || !appealText.trim()}>
                      Submit appeal
                    </Button>
                  </div>
                )}
              </DashboardPanel>
            )}

            {activePage === 'appeals' && isStaff && (
              <DashboardPanel title="Appeals" description="User appeals against suspensions" className="dashboard-panel--wide">
                {appealsError && (
                  <DashboardBanner
                    title="Could not load appeals"
                    message={appealsError}
                    actionLabel="Retry"
                    onAction={() => setAppealsRetry((value) => value + 1)}
                  />
                )}
                {isAppealsLoading ? (
                  <div className="dashboard-page__appeals-list" aria-busy="true" aria-label="Loading appeals">{[0, 1, 2].map((i) => (<div key={i} className="dashboard-page__appeal-item"><div className="dashboard-skeleton__line dashboard-skeleton__line--title" /><div className="dashboard-skeleton__line" /><div className="dashboard-skeleton__line" /></div>))}</div>
                ) : staffAppeals.length === 0 ? (
                  !appealsError && <p>No pending appeals.</p>
                ) : (
                  <>
                    <BulkActionBar
                      selectedCount={appealSelection.count}
                      totalCount={visibleAppeals.length}
                      allSelected={allVisibleAppealsSelected}
                      onToggleAll={() => appealSelection.toggleAll(visibleAppealIds)}
                      onClear={appealSelection.clear}
                      disabled={isBulkAppealsWorking || resolvingAppealId !== null}
                    >
                      <Button
                        variant="primary"
                        onClick={() => setBulkAppealAction('lift')}
                        disabled={isBulkAppealsWorking}
                      >
                        Remove punishments
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => setBulkAppealAction('deny')}
                        disabled={isBulkAppealsWorking}
                      >
                        Deny
                      </Button>
                      <Button
                        variant="danger"
                        onClick={() => setBulkAppealAction('delete')}
                        disabled={isBulkAppealsWorking}
                      >
                        Delete
                      </Button>
                    </BulkActionBar>
                    <div className="dashboard-page__appeals-list">
                      {visibleAppeals.map((appeal) => (
                        <div
                          key={appeal.id}
                          className={`dashboard-page__appeal-item${appealSelection.isSelected(appeal.id) ? ' dashboard-page__appeal-item--selected' : ''}`}
                        >
                          <div className="dashboard-page__appeal-item__header">
                            <Checkbox
                              checked={appealSelection.isSelected(appeal.id)}
                              onChange={() => appealSelection.toggle(appeal.id)}
                              aria-label={`Select appeal from ${appeal.userUsername}`}
                            />
                            <span className="dashboard-page__appeal-item__user">{appeal.userUsername}</span>
                          </div>
                            <p className="dashboard-page__appeal-item__text">{appeal.text}</p>
                            {appealResolveErrors[appeal.id] && (
                              <p className="dashboard-page__error" role="alert">{appealResolveErrors[appeal.id]}</p>
                            )}
                            <div className="dashboard-page__appeal-item__actions">
                              <Button
                                variant="primary"
                                onClick={() => setPunishmentToRemove({ id: appeal.id, label: appeal.userUsername })}
                                isLoading={resolvingAppealId === appeal.id}
                                disabled={resolvingAppealId !== null}
                              >
                                Remove punishment
                              </Button>
                              <Button
                                variant="secondary"
                                onClick={() => void handleResolveStaffAppeal(appeal.id, 'deny')}
                                disabled={resolvingAppealId !== null}
                              >
                                Deny
                              </Button>
                              <Button
                                variant="danger"
                                onClick={() => setAppealToDelete({ id: appeal.id, label: appeal.userUsername })}
                                disabled={resolvingAppealId !== null}
                              >
                                Delete
                              </Button>
                            </div>
                          </div>
                        ))}
                    </div>
                    <Pagination page={safeAppealsPage} totalPages={appealsTotalPages} onPageChange={setAppealsPage} />
                    <ConfirmDialog
                      isOpen={bulkAppealAction !== null}
                      onCancel={() => setBulkAppealAction(null)}
                      onConfirm={() => void handleBulkAppealAction()}
                      title={
                        bulkAppealAction === 'lift'
                          ? `Remove punishments for ${appealSelection.count} appeal${appealSelection.count === 1 ? '' : 's'}?`
                          : bulkAppealAction === 'deny'
                            ? `Deny ${appealSelection.count} appeal${appealSelection.count === 1 ? '' : 's'}?`
                            : `Delete ${appealSelection.count} appeal${appealSelection.count === 1 ? '' : 's'}?`
                      }
                      confirmText={isBulkAppealsWorking ? 'Processing...' : 'Confirm'}
                      cancelText="Cancel"
                      isDangerous={bulkAppealAction === 'delete'}
                    >
                      <p>
                        {bulkAppealAction === 'lift'
                          ? 'Selected users will have their active suspensions lifted.'
                          : bulkAppealAction === 'deny'
                            ? 'Selected appeals will be marked as denied.'
                            : 'Selected appeals will be permanently deleted.'}
                      </p>
                    </ConfirmDialog>
                  </>
                )}
              </DashboardPanel>
            )}

            {activePage === 'controls' && isStaff && (
              <DashboardPanel title="Controls" description="Manage global platform controls and maintenance mode" className="dashboard-panel--wide">
                <Suspense fallback={<DashboardContentSkeleton />}>
                  <ControlsPanel />
                </Suspense>
              </DashboardPanel>
            )}
          </>
        )}
        </ErrorBoundary>
          </>
        )}
        </main>
        <DragOverlay>
          {activeSidebarDragId ? (() => {
            if (activeSidebarDragId.startsWith('store-tab:') || activeSidebarDragId.startsWith('sidebar-tab:')) {
              const tabId = activeSidebarDragId.split(':')[1];
              const tab = availableSidebarTabs.find((t) => t.id === tabId);
              if (!tab) return null;
              return (
                <div className="n-sidebar__tab n-sidebar__tab--customising" style={{ width: 200, pointerEvents: 'none' }}>
                  <span className="n-sidebar__icon" aria-hidden="true">{sidebarIconFor(tab.id)}</span>
                  <span className="n-sidebar__label">{tab.name}</span>
                </div>
              );
            }
            if (activeSidebarDragId.startsWith('store-widget:') || activeSidebarDragId.startsWith('sidebar-widget:')) {
              const widgetId = activeSidebarDragId.split(':')[1];
              return (
                <div className="n-sidebar__tab n-sidebar__tab--customising" style={{ width: 200, pointerEvents: 'none' }}>
                  <span className="n-sidebar__label">{widgetId === 'devices' ? 'Devices widget' : 'Chats widget'}</span>
                </div>
              );
            }
            return null;
          })() : null}
        </DragOverlay>
      </DndContext>
      <SessionsModal isOpen={isSessionsOpen} onClose={() => setIsSessionsOpen(false)} />
      <PasskeysModal isOpen={isPasskeysOpen} onClose={() => setIsPasskeysOpen(false)} />
      {isChangePasswordOpen && (
        <ChangePasswordModal
          isOpen={isChangePasswordOpen}
          onClose={() => setIsChangePasswordOpen(false)}
          onChanged={() => {
            setIsChangePasswordOpen(false);
            void navigate('/auth', { replace: true });
          }}
        />
      )}
      {isChangeEmailOpen && (
        <ChangeEmailModal
          isOpen={isChangeEmailOpen}
          onClose={() => setIsChangeEmailOpen(false)}
          onChanged={async (updatedUser) => {
            setIsChangeEmailOpen(false);
            setUser(updatedUser);
            updateStoredAccount(updatedUser);
            api.users.invalidateMe();
          }}
        />
      )}
      {isChangeUsernameOpen && (
        <ChangeUsernameModal
          isOpen={isChangeUsernameOpen}
          onClose={() => setIsChangeUsernameOpen(false)}
          onChanged={async (updatedUser) => {
            setIsChangeUsernameOpen(false);
            setUser(updatedUser);
            updateStoredAccount(updatedUser);
            api.users.invalidateMe();
          }}
        />
      )}
      <ConfirmDialog
        isOpen={punishmentToRemove !== null}
        onCancel={() => setPunishmentToRemove(null)}
        onConfirm={() => {
          const target = punishmentToRemove;
          setPunishmentToRemove(null);
          if (!target) return;
          if (target.id === activeSuspension?.id) {
            void handleLiftSuspension();
          } else {
            void handleResolveStaffAppeal(target.id, 'lift');
          }
        }}
        title="Remove punishment?"
        confirmText="Remove punishment"
        isDangerous
      >
        <p>
          This will lift the punishment for {punishmentToRemove?.label ?? 'this user'}
          {punishmentToRemove?.id === activeSuspension?.id ? '.' : ' and mark the appeal as accepted.'}
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        isOpen={appealToDelete !== null}
        onCancel={() => setAppealToDelete(null)}
        onConfirm={() => {
          const target = appealToDelete;
          setAppealToDelete(null);
          if (!target) return;
          void handleDeleteStaffAppeal(target.id);
        }}
        title="Delete appeal?"
        confirmText="Delete appeal"
        isDangerous
      >
        <p>
          This will permanently delete the appeal from {appealToDelete?.label ?? 'this user'}.
        </p>
      </ConfirmDialog>

      <KeyboardShortcutsDialog
        isOpen={isKeyboardShortcutsOpen}
        onClose={() => setIsKeyboardShortcutsOpen(false)}
        sendShortcut={assistantSendShortcut}
      />
      <NotificationToastStack
        notifications={notificationToasts}
        onDismiss={dismissNotificationToast}
        onOpen={openNotificationToast}
      />
      <nav className="dashboard-mobile-tabbar" aria-label="Mobile navigation">
        {([
          { id: 'overview', label: 'Overview' },
          { id: 'devices', label: 'Devices' },
          { id: 'queries', label: 'Queries' },
          { id: 'assistant', label: 'Iris' },
        ] as const).map((item) => {
          const isActive = !isCustomisingSidebar && activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`dashboard-mobile-tabbar__item${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                setMobileNavOpen(false);
                changeTab(item.id);
              }}
            >
              <span className="dashboard-mobile-tabbar__icon" aria-hidden="true">
                {sidebarIconFor(item.id)}
              </span>
              <span className="dashboard-mobile-tabbar__label">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          className={`dashboard-mobile-tabbar__item${mobileNavOpen ? ' is-active' : ''}`}
          aria-expanded={mobileNavOpen}
          aria-controls="dashboard-mobile-sidebar"
          onClick={() => setMobileNavOpen((open) => !open)}
        >
          <span className="dashboard-mobile-tabbar__icon" aria-hidden="true">
            <IconDots size={16} strokeWidth={1.5} />
          </span>
          <span className="dashboard-mobile-tabbar__label">More</span>
        </button>
      </nav>
    </div>
  );
};
