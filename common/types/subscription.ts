import type { BadgeId } from './badges';

export type SubscriptionTier = Extract<
  BadgeId,
  'plus' | 'pro' | 'business'
>;

export const SUBSCRIPTION_TIERS: readonly SubscriptionTier[] = [
  'plus',
  'pro',
  'business',
];

/**
 * Ranking used to compare tiers. Higher is better: plus < pro < business.
 */
export const SUBSCRIPTION_TIER_RANK: Record<SubscriptionTier, number> = {
  plus: 0,
  pro: 1,
  business: 2,
};

export function isSubscriptionTier(value: unknown): value is SubscriptionTier {
  return typeof value === 'string' && (SUBSCRIPTION_TIERS as readonly string[]).includes(value);
}

export const PURCHASABLE_SUBSCRIPTION_TIERS: readonly SubscriptionTier[] = [
  'plus',
  'pro',
  'business',
];

export function isPurchasableTier(value: unknown): value is SubscriptionTier {
  return isSubscriptionTier(value) && (PURCHASABLE_SUBSCRIPTION_TIERS as readonly string[]).includes(value);
}

export type PaidSubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'incomplete'
  | 'incomplete_expired'
  | 'paused';

export type PublicSubscription = {
  tier: SubscriptionTier;
  expiresAt: Date | null;
  seats?: number;
};

export type BillingInterval = 'month' | 'year';

export const BILLING_INTERVALS: readonly BillingInterval[] = ['month', 'year'];

export function isBillingInterval(value: unknown): value is BillingInterval {
  return value === 'month' || value === 'year';
}

export type SubscriptionPlan = {
  tier: SubscriptionTier;
  interval: BillingInterval;
  priceId: string | null;
  amount: number | null;
  currency: string | null;
  trialDays: number;
};
