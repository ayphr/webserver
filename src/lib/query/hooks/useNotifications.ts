import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { queryKeys } from '../keys';

export function useNotificationsUnreadCount(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.notificationsUnread(),
    queryFn: () => api.notifications.unreadCount(),
    enabled: options?.enabled ?? true,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}
