import { useQuery } from '@tanstack/react-query';
import {
  getSeedFlagValues,
  type FeatureFlagKey,
  type FeatureFlagValueMap,
} from '@common';
import { api } from '../api';
import { queryKeys } from '../query';

const SEED_FLAGS = getSeedFlagValues();

export function useSystemFlags(): {
  flags: Partial<FeatureFlagValueMap>;
  isLoading: boolean;
  stackVersion: number;
} {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.systemFlags(),
    queryFn: async () => api.getSystemFlags(),
    staleTime: 30_000,
    retry: 1,
  });

  return {
    flags: data?.flags ?? SEED_FLAGS,
    stackVersion: data?.stackVersion ?? 0,
    isLoading,
  };
}

export function useFeatureFlags(options: { enabled?: boolean } = {}): {
  flags: Partial<FeatureFlagValueMap>;
  isLoading: boolean;
  stackVersion: number;
  teamId: string | null;
  getFlag: <K extends FeatureFlagKey>(key: K) => FeatureFlagValueMap[K];
  isEnabled: (key: FeatureFlagKey) => boolean;
} {
  const enabled = options.enabled ?? true;
  const system = useSystemFlags();
  const client = useQuery({
    queryKey: queryKeys.featureFlags(),
    queryFn: async () => api.getClientFlags(),
    enabled,
    staleTime: 30_000,
    retry: 1,
  });

  const merged: Partial<FeatureFlagValueMap> = enabled && client.data?.flags
    ? { ...system.flags, ...client.data.flags }
    : system.flags;

  const getFlag = <K extends FeatureFlagKey>(key: K): FeatureFlagValueMap[K] => {
    const val = merged[key];
    return (val !== undefined ? val : SEED_FLAGS[key]) as FeatureFlagValueMap[K];
  };

  const isEnabled = (key: FeatureFlagKey): boolean => Boolean(getFlag(key));

  return {
    flags: merged,
    isLoading: enabled ? (client.isLoading && system.isLoading) : system.isLoading,
    stackVersion: client.data?.stackVersion ?? system.stackVersion,
    teamId: client.data?.teamId ?? null,
    getFlag,
    isEnabled,
  };
}
