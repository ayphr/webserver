import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { queryKeys } from '../keys';

export function useDevicesMine() {
  return useQuery({
    queryKey: queryKeys.devicesMine(),
    queryFn: () => api.devices.listMine(),
    refetchInterval: 30_000,
  });
}

export function useDeviceUploadActivity(days = 7) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return useQuery({
    queryKey: queryKeys.deviceUploadActivity(days, timezone),
    queryFn: () => api.devices.getUploadActivity({ days, timezone }),
    refetchInterval: 30_000,
  });
}
