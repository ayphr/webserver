import type { PlanFeatures, PlanTier, PublicUser } from '../types';
import { PLAN_FEATURES } from '../types/plans';

export type PlanUser =
  | PlanTier
  | Pick<PublicUser, 'subscription'>
  | null
  | undefined;

const LEGACY_TIER_MAP: Record<string, PlanTier> = {
  free: 'free',
  lite: 'free',
  plus: 'plus',
  pro: 'pro',
  ultra: 'business',
  business: 'business',
  'team-lite': 'plus',
  'team-plus': 'pro',
  'team-ultra': 'business',
  'team-business': 'business',
};

export function normalizePlanTier(tier: unknown): PlanTier {
  if (typeof tier === 'string' && tier in LEGACY_TIER_MAP) {
    return LEGACY_TIER_MAP[tier]!;
  }
  return 'free';
}

export function getPlanTier(user: PlanUser): PlanTier {
  if (!user) return 'free';
  if (typeof user === 'string') return normalizePlanTier(user);

  if ('subscription' in user) {
    return normalizePlanTier(user.subscription?.tier);
  }

  return 'free';
}

export function resolvePlanTier(user: PlanUser): PlanTier {
  return getPlanTier(user);
}

export function getUserPlanTier(user: PlanUser): PlanTier {
  return getPlanTier(user);
}

export function getTierForUser(user: PlanUser): PlanTier {
  return getPlanTier(user);
}

export function getPlanSeats(user: PlanUser): number {
  if (!user) return 1;
  if (typeof user === 'string') return 1;

  if ('subscription' in user && user.subscription && typeof user.subscription.seats === 'number') {
    return Math.max(1, user.subscription.seats);
  }

  return 1;
}

export function getPlanFeatures(plan: PlanTier | PlanUser, _seatsOverride?: number): PlanFeatures {
  void _seatsOverride;
  if (typeof plan === 'string') {
    return PLAN_FEATURES[normalizePlanTier(plan)];
  }

  return getPlanFeaturesForUser(plan);
}

export function getPlanFeaturesForTier(tier: PlanTier, _seats = 1): PlanFeatures {
  void _seats;
  return getPlanFeatures(tier);
}

export function getPlanFeaturesForUser(user: PlanUser, _seatsOverride?: number): PlanFeatures {
  void _seatsOverride;
  const tier = getPlanTier(user);
  return PLAN_FEATURES[tier];
}

export function getUserPlanFeatures(user: PlanUser, seatsOverride?: number): PlanFeatures {
  return getPlanFeaturesForUser(user, seatsOverride);
}

export function getFeaturesForPlan(plan: PlanTier | PlanUser, seatsOverride?: number): PlanFeatures {
  return getPlanFeatures(plan, seatsOverride);
}

export function getPlanMaxDevices(user: PlanUser): number {
  return getPlanFeaturesForUser(user).maxDevices;
}

export function getPlanMaxDataPoints(user: PlanUser, seatsOverride?: number): number {
  return getPlanFeaturesForUser(user, seatsOverride).sharedMaxDataPointsPerUser;
}

export function getPlanDataRetentionDays(user: PlanUser): number {
  return getPlanFeaturesForUser(user).dataRetentionDays;
}
