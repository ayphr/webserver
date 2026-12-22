import type Stripe from 'stripe';
import type { BillingInterval, SubscriptionPlan, SubscriptionTier } from '@common';
import { isSubscriptionTier, BILLING_INTERVALS, PURCHASABLE_SUBSCRIPTION_TIERS } from '@common';
import {
  STRIPE_EXTRA_USER_PRICE_ID,
  STRIPE_EXTRA_USER_YEARLY_PRICE_ID,
  STRIPE_PRICE_TIERS,
  STRIPE_TRIAL_DAYS,
} from '../env';
import { getStripe } from './stripeClient';
import { createLogger } from './logger';

const log = createLogger('stripe-catalog');

export function isExtraUserAddonItem(item: Stripe.SubscriptionItem | undefined): boolean {
  if (!item) return false;
  if (item.price?.metadata?.addon === 'extra_user') return true;
  const priceId = item.price?.id;
  if (!priceId) return false;
  return (
    (Boolean(STRIPE_EXTRA_USER_PRICE_ID) && priceId === STRIPE_EXTRA_USER_PRICE_ID)
    || (Boolean(STRIPE_EXTRA_USER_YEARLY_PRICE_ID) && priceId === STRIPE_EXTRA_USER_YEARLY_PRICE_ID)
  );
}

export function getExtraUserAddonPriceId(interval: BillingInterval): string | null {
  if (interval === 'year') {
    return STRIPE_EXTRA_USER_YEARLY_PRICE_ID || null;
  }
  return STRIPE_EXTRA_USER_PRICE_ID || null;
}

export function getBaseSubscriptionItem(subscription: Stripe.Subscription): Stripe.SubscriptionItem | undefined {
  return subscription.items.data.find((item) => !isExtraUserAddonItem(item));
}

export function getPriceIdForTier(tier: SubscriptionTier, interval: BillingInterval): string | null {
  for (const [priceId, config] of Object.entries(STRIPE_PRICE_TIERS)) {
    if (config.tier === tier && config.interval === interval) return priceId;
  }
  return null;
}

export function getBillingIntervalFromStripeSubscription(
  subscription: Stripe.Subscription,
): BillingInterval | undefined {
  const interval = getBaseSubscriptionItem(subscription)?.price?.recurring?.interval;
  if (interval === 'year') return 'year';
  if (interval === 'month') return 'month';
  return undefined;
}

let plansCache: { expiresAt: number; plans: SubscriptionPlan[] } | null = null;
const PLANS_CACHE_MS = 5 * 60 * 1000;

export async function getSubscriptionPlans(): Promise<SubscriptionPlan[]> {
  if (plansCache && plansCache.expiresAt > Date.now()) return plansCache.plans;

  const stripe = getStripe();
  const plans = await Promise.all(
    PURCHASABLE_SUBSCRIPTION_TIERS.flatMap((tier) =>
      BILLING_INTERVALS.map(async (interval): Promise<SubscriptionPlan> => {
        const priceId = getPriceIdForTier(tier, interval);
        const base: SubscriptionPlan = {
          tier,
          interval,
          priceId,
          amount: null,
          currency: null,
          trialDays: STRIPE_TRIAL_DAYS,
        };

        if (!priceId || !stripe) return base;

        try {
          const price = await stripe.prices.retrieve(priceId);
          return { ...base, amount: price.unit_amount, currency: price.currency };
        } catch (error) {
          log.warn({ error, priceId, tier, interval }, 'failed to retrieve Stripe price');
          return base;
        }
      }),
    ),
  );

  plansCache = { expiresAt: Date.now() + PLANS_CACHE_MS, plans };
  return plans;
}

export function resolveTierFromStripeSubscription(subscription: Stripe.Subscription): SubscriptionTier | null {
  for (const item of subscription.items.data) {
    if (isExtraUserAddonItem(item)) continue;
    if (isSubscriptionTier(item.price?.metadata?.tier)) return item.price.metadata.tier;

    const mapped = item.price?.id ? STRIPE_PRICE_TIERS[item.price.id]?.tier : undefined;
    if (isSubscriptionTier(mapped)) return mapped;
  }

  return null;
}
