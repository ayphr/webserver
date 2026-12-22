import { useQuery } from '@tanstack/react-query';
import { DEFAULT_SYSTEM_CONTROLS, type PublicSystemControls } from '@common';
import { api } from '../api';
import { queryKeys } from '../query';

const DEFAULT_PUBLIC_CONTROLS: PublicSystemControls = { ...DEFAULT_SYSTEM_CONTROLS };

export function useSystemControls(): {
  controls: PublicSystemControls;
  isLoading: boolean;
} {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.systemControls(),
    queryFn: async () => {
      const payload = await api.getSystemControls();
      return payload.controls;
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });

  return {
    controls: data ?? DEFAULT_PUBLIC_CONTROLS,
    isLoading,
  };
}
