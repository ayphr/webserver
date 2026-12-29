import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IconAlertCircle,
  IconBan,
  IconBell,
  IconCheck,
  IconCloud,
  IconCreditCard,
  IconInfoCircle,
  IconLogin,
  IconMessage,
  IconShieldLock,
  IconUsersGroup,
} from '@tabler/icons-react';
import {
  type NotificationFilter,
  type NotificationListPayload,
  type NotificationType,
  type UserNotification,
} from '@common';
import { api } from '../../lib/api';
import { getRelativeTime } from '../../lib/date';
import { Button, createTabKeyDownHandler, Pagination, SkeletonRows } from '../common';
import { NotificationMarkdown } from './NotificationMarkdown';
import '../common/Tabs.css';
import './NotificationsPanel.css';

const PAGE_SIZE = 5;



type NotificationsPanelProps = {
  onNavigate?: (tab: string) => void;
  onUnreadChange?: (count: number) => void;
};

function NotificationIcon({ type }: Readonly<{ type: NotificationType }>) {
  switch (type) {
    case 'login':
      return <IconLogin size={18} strokeWidth={1.75} />;
    case 'team_invite':
    case 'team':
      return <IconUsersGroup size={18} strokeWidth={1.75} />;
    case 'security':
      return <IconShieldLock size={18} strokeWidth={1.75} />;
    case 'punishment':
      return <IconBan size={18} strokeWidth={1.75} />;
    case 'appeal':
      return <IconMessage size={18} strokeWidth={1.75} />;
    case 'subscription':
      return <IconCreditCard size={18} strokeWidth={1.75} />;
    case 'assistant_task':
      return <IconCloud size={18} strokeWidth={1.75} />;
    case 'system':
    default:
      return <IconInfoCircle size={18} strokeWidth={1.75} />;
  }
}

export function NotificationsPanel({ onNavigate, onUnreadChange }: Readonly<NotificationsPanelProps>) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<NotificationFilter>('unread');
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const listQuery = useQuery({
    queryKey: ['notifications', activeTab, page, PAGE_SIZE],
    queryFn: () => api.notifications.list({ filter: activeTab, page, pageSize: PAGE_SIZE }),
  });
  const data: NotificationListPayload = listQuery.data ?? {
    notifications: [],
    total: 0,
    unreadCount: 0,
    page: 1,
    pageSize: PAGE_SIZE,
    totalPages: 1,
  };
  const isLoading = !listQuery.data && listQuery.isPending;
  const [error, setError] = useState<string | null>(null);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const tabIdPrefix = useId();

  useEffect(() => {
    if (listQuery.data) onUnreadChange?.(listQuery.data.unreadCount);
  }, [listQuery.data, onUnreadChange]);

  const queryError = listQuery.error instanceof Error ? listQuery.error.message : listQuery.error ? 'Failed to load notifications' : null;
  const effectiveError = error ?? queryError;

  const totalPages = Math.max(1, listQuery.data?.totalPages ?? 1);
  const safePage = Math.min(page, totalPages);

  const handleTabChange = (tab: NotificationFilter) => {
    setActiveTab(tab);
    setPage(1);
  };

  const handleTabsKeyDown = createTabKeyDownHandler<NotificationFilter>(handleTabChange);

  const handleSelect = async (notification: UserNotification) => {
    if (!notification.read) {
      try {
        const unreadCount = await api.notifications.markRead(notification.id);
        onUnreadChange?.(unreadCount);
        await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to mark notification as read');
      }
    }
    const link = notification.link ?? '/dashboard/notifications';
    const target = new URL(link, globalThis.location.origin);
    const tab = target.searchParams.get('tab');
    if (tab && onNavigate) onNavigate(tab);
    else navigate(link);
  };

  const handleMarkAllRead = async () => {
    setIsMarkingAll(true);
    setError(null);
    try {
      const unreadCount = await api.notifications.markAllRead();
      onUnreadChange?.(unreadCount);
      setPage(1);
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark notifications as read');
    } finally {
      setIsMarkingAll(false);
    }
  };

  if (isLoading) {
    return <div aria-busy="true" aria-label="Loading notifications"><SkeletonRows count={4} height={68} /></div>;
  }

  return (
    <div className="notifications-panel">
      <div className="notifications-panel__toolbar">
        <div className="notifications-panel__controls">
          <div className="ui-tabs" role="tablist" aria-label="Notification views" onKeyDown={handleTabsKeyDown}>
            {(['unread', 'all'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                data-tab-id={tab}
                aria-selected={activeTab === tab}
                aria-controls={`${tabIdPrefix}-panel-list`}
                id={`${tabIdPrefix}-tab-${tab}`}
                tabIndex={activeTab === tab ? 0 : -1}
                className={`ui-tab ${activeTab === tab ? 'ui-tab--active' : ''}`}
                onClick={() => handleTabChange(tab)}
              >
                {tab === 'unread' ? 'Unread' : 'All'}
              </button>
            ))}
          </div>
          <span className="notifications-panel__summary" aria-live="polite">
            {data.unreadCount > 0 ? `${data.unreadCount} unread` : 'All caught up'}
          </span>
        </div>
        <div className="notifications-panel__actions">
          <Button
            variant="secondary"
            onClick={() => void handleMarkAllRead()}
            disabled={data.unreadCount === 0 || isMarkingAll}
            isLoading={isMarkingAll}
          >
            <IconCheck size={16} />
            Mark all as read
          </Button>
        </div>
      </div>

      {effectiveError && (
        <div className="notifications-panel__error" role="alert">
          <IconAlertCircle aria-hidden="true" size={18} strokeWidth={1.75} />
          <span>{effectiveError}</span>
        </div>
      )}

      <div
        id={`${tabIdPrefix}-panel-list`}
        role="tabpanel"
        aria-labelledby={`${tabIdPrefix}-tab-${activeTab}`}
        tabIndex={0}
      >
        {data.notifications.length === 0 ? (
          <div className="notifications-panel__empty">
            <IconBell size={28} strokeWidth={1.5} aria-hidden="true" />
            <p>{activeTab === 'unread' ? 'No unread notifications.' : 'No notifications yet.'}</p>
            <span>
              {activeTab === 'unread'
                ? 'You are all caught up. New updates will appear here.'
                : 'Account, security, and team updates will appear here.'}
            </span>
          </div>
        ) : (
          <ul className="notifications-panel__list">
            {data.notifications.map((notification) => (
              <li key={notification.id}>
                <article
                  className={`notifications-panel__item ${notification.read ? '' : 'notifications-panel__item--unread'}`}
                  onClick={(e) => {
                    if (e.target instanceof Element && e.target.closest('button, a')) return;
                    if (globalThis.getSelection()?.toString()) return;
                    void handleSelect(notification);
                  }}
                >
                  <span className="notifications-panel__icon">
                    <NotificationIcon type={notification.type} />
                  </span>
                  <div className="notifications-panel__body">
                    <span className="notifications-panel__title">
                      <button
                        type="button"
                        className="notifications-panel__open"
                        onClick={() => void handleSelect(notification)}
                        aria-label={`Open notification: ${notification.title}`}
                      >
                        {notification.title}
                      </button>
                      {!notification.read && <span className="notifications-panel__dot" aria-label="Unread" />}
                    </span>
                    <NotificationMarkdown
                      content={notification.message}
                      className="notifications-panel__message"
                    />
                    <time
                      className="notifications-panel__time"
                      dateTime={notification.createdAt.toISOString()}
                    >
                      {getRelativeTime(notification.createdAt)}
                    </time>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Pagination
        page={safePage}
        totalPages={totalPages}
        onPageChange={setPage}
        disabled={isLoading || isMarkingAll}
      />


    </div>
  );
}
