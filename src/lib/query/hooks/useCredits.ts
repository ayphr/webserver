import { useQuery } from '@tanstack/react-query';
import type { CreditBalance, CreditTransactionsQuery } from '@common';
import { api } from '../../api';
import { queryKeys } from '../keys';

export function useCreditsMe(initialData?: CreditBalance | null) {
  return useQuery({
    queryKey: queryKeys.creditsMe(),
    queryFn: () => api.credits.me(),
    initialData: initialData ?? undefined,
  });
}

export function useCreditTransactions(query: CreditTransactionsQuery = {}, enabled = true) {
  return useQuery({
    queryKey: queryKeys.creditTransactions(query),
    queryFn: () => api.credits.transactions(query),
    enabled,
  });
}
