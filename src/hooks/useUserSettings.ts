import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  defaultUserSettings,
  mergeUserSettings,
  type UserSettings,
  type UserSettingsPatch,
} from '@common';
import { api } from '../lib/api';
import { queryKeys } from '../lib/query';

export function useUserSettings(options?: { enabled?: boolean }) {
  const queryClient = useQueryClient();
  const enabled = options?.enabled ?? true;

  const query = useQuery({
    queryKey: queryKeys.userSettings(),
    queryFn: () => api.settings.getAll(),
    enabled,
    staleTime: 60_000,
  });

  const mutation = useMutation({
    mutationFn: (patch: UserSettingsPatch) => api.settings.patch(patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.userSettings() });
      const previous = queryClient.getQueryData<UserSettings>(queryKeys.userSettings());
      queryClient.setQueryData<UserSettings>(queryKeys.userSettings(), (current) =>
        mergeUserSettings(current ?? defaultUserSettings(), patch),
      );
      return { previous };
    },
    onError: (_error, _patch, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.userSettings(), context.previous);
      }
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.userSettings(), saved);
    },
  });

  const patchSettings = useCallback(
    (patch: UserSettingsPatch) => mutation.mutateAsync(patch),
    [mutation],
  );

  return {
    settings: query.data ?? defaultUserSettings(),
    isLoading: enabled && !query.data && query.isPending,
    error: mutation.error ?? query.error ?? null,
    patchSettings,
    isSaving: mutation.isPending,
  };
}
