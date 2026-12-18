import { useQuery } from '@tanstack/react-query';
import type { CreditBalance } from '@common';
import { api } from '../../api';
import { queryKeys } from '../keys';

export function useCreditsMe(initialData?: CreditBalance | null) {
  return useQuery({
    queryKey: queryKeys.creditsMe(),
    queryFn: () => api.credits.me(),
    initialData: initialData ?? undefined,
    refetchInterval: 30_000,
  });
}

export function useCreditTransactions(limit = 50) {
  return useQuery({
    queryKey: queryKeys.creditTransactions(limit),
    queryFn: () => api.credits.transactions(limit),
    refetchInterval: 30_000,
  });
}
