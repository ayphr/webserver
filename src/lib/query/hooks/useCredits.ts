import { useQuery } from '@tanstack/react-query';
import type { CreditBalance, CreditTransactionsQuery } from '@common';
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

export function useCreditTransactions(query: CreditTransactionsQuery = {}, enabled = true) {
  return useQuery({
    queryKey: queryKeys.creditTransactions(query),
    queryFn: () => api.credits.transactions(query),
    enabled,
    refetchInterval: 30_000,
  });
}
