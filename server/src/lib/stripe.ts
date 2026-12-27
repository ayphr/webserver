import Stripe from 'stripe';
import type { BillingInterval, SubscriptionTier } from '@common';
import { STRIPE_TRIAL_DAYS } from '../env';
import { createLogger } from './logger';
import { getStripe } from './stripeClient';
export { getStripe } from './stripeClient';
export {
  getBaseSubscriptionItem,
  getBillingIntervalFromStripeSubscription,
  getExtraUserAddonPriceId,
  getPriceIdForTier,
  getSubscriptionPlans,
  isExtraUserAddonItem,
  resolveTierFromStripeSubscription,
} from './stripeCatalog';
import {
  getBaseSubscriptionItem,
  getBillingIntervalFromStripeSubscription,
  getExtraUserAddonPriceId,
  isExtraUserAddonItem,
} from './stripeCatalog';

const log = createLogger('stripe');

/** Returns false instead of throwing when a stored customer was deleted in Stripe. */
export async function stripeCustomerExists(customerId: string): Promise<boolean> {
  const stripe = getStripe();
  if (!stripe) return false;
  try {
    const customer = await stripe.customers.retrieve(customerId);
    return !('deleted' in customer && customer.deleted === true);
  } catch (error) {
    log.warn({ error, customerId }, 'stored Stripe customer is unavailable');
    return false;
  }
}

export async function constructStripeEvent(payload: string | Buffer, signature: string, secret: string): Promise<Stripe.Event> {
  const stripe = getStripe();
  if (!stripe) {
    throw new Error('Stripe is not configured');
  }

  return stripe.webhooks.constructEventAsync(payload, signature, secret);
}export async function createTeamStripeCustomer(params: {
  teamId: string;
  name: string;
}): Promise<string | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const customer = await stripe.customers.create({
    name: params.name,
    metadata: { teamId: params.teamId },
  });

  return customer.id;
}

const HOSTED_CHECKOUT_DEFAULTS = {
  billing_address_collection: 'auto',
  allow_promotion_codes: true,
  consent_collection: {
    terms_of_service: 'required',
  },
  custom_text: {
    terms_of_service_acceptance: {
      message:
        "I agree to Ayphr's [Terms of Service](https://ayphr.com/policies/terms) and [Privacy Policy](https://ayphr.com/policies/privacy)",
    },
  },
  submit_type: 'auto',
  integration_identifier: 'hosted_web_0001',
  saved_payment_method_options: {
    payment_method_save: 'enabled',
  },
  origin_context: 'web',
  ui_mode: 'hosted_page',
} satisfies Partial<Stripe.Checkout.SessionCreateParams>;

export async function createTeamCheckoutSession(params: {
  customerId: string;
  priceId: string;
  tier: SubscriptionTier;
  teamId: string;
  successUrl: string;
  cancelUrl: string;
  quantity?: number;
}): Promise<string | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const session = await stripe.checkout.sessions.create({
    ...HOSTED_CHECKOUT_DEFAULTS,
    mode: 'subscription',
    customer: params.customerId,
    line_items: [{ price: params.priceId, quantity: Math.max(1, params.quantity ?? 1) }],
    payment_method_collection: 'always',
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
    metadata: { teamId: params.teamId, tier: params.tier },
    subscription_data: {
      trial_period_days: STRIPE_TRIAL_DAYS,
      metadata: { teamId: params.teamId, tier: params.tier },
    },
  });

  return session.url;
}

export async function createAdditionalCreditsCheckoutSession(params: {
  customerId: string;
  priceId: string;
  teamId: string;
  actorUuid: string;
  credits: number;
  successUrl: string;
  cancelUrl: string;
}): Promise<string | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const session = await stripe.checkout.sessions.create({
    ...HOSTED_CHECKOUT_DEFAULTS,
    mode: 'payment',
    customer: params.customerId,
    line_items: [{ price: params.priceId, quantity: Math.max(1, Math.floor(params.credits)) }],
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
    metadata: {
      kind: 'additional_credits',
      teamId: params.teamId,
      actorUuid: params.actorUuid,
      credits: String(Math.max(1, Math.floor(params.credits))),
    },
  });

  return session.url;
}

export async function cancelTeamStripeSubscription(subscriptionId: string): Promise<boolean> {
  const stripe = getStripe();
  if (!stripe) return false;
  try {
    await stripe.subscriptions.cancel(subscriptionId);
    return true;
  } catch (error) {
    log.warn({ error, subscriptionId }, 'failed to cancel team Stripe subscription');
    return false;
  }
}

export async function changeTeamStripeSubscription(
  subscriptionId: string,
  priceId: string,
  quantity: number,
  targetTier?: SubscriptionTier,
  targetInterval?: BillingInterval,
): Promise<Stripe.Subscription | null> {
  const stripe = getStripe();
  if (!stripe) return null;
  const current = await stripe.subscriptions.retrieve(subscriptionId);
  const item = getBaseSubscriptionItem(current);
  if (!item) return null;

  const items: Stripe.SubscriptionUpdateParams.Item[] = [
    { id: item.id, price: priceId, quantity: Math.max(1, quantity) },
  ];

  // Keep extra-user addon items on the same billing interval (or remove when leaving Business)
  // in the same Stripe update call so Stripe never rejects a mixed-interval subscription.
  const addonItem = current.items.data.find((subItem) => isExtraUserAddonItem(subItem));
  if (addonItem) {
    if (targetTier && targetTier !== 'business') {
      items.push({ id: addonItem.id, deleted: true });
    } else if (targetInterval) {
      const addonPriceId = getExtraUserAddonPriceId(targetInterval);
      if (addonPriceId && addonItem.price?.id !== addonPriceId) {
        items.push({ id: addonItem.id, price: addonPriceId, quantity: addonItem.quantity ?? 1 });
      }
    }
  }

  return stripe.subscriptions.update(subscriptionId, {
    items,
    proration_behavior: 'create_prorations',
  });
}

export async function createBillingPortalSession(params: {
  customerId: string;
  returnUrl: string;
}): Promise<string | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const session = await stripe.billingPortal.sessions.create({
    customer: params.customerId,
    return_url: params.returnUrl,
  });

  return session.url;
}

export async function retrieveStripeSubscription(id: string): Promise<Stripe.Subscription | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  return stripe.subscriptions.retrieve(id);
}

export async function updateSubscriptionQuantity(
  stripeSubscriptionId: string,
  quantity: number,
): Promise<Stripe.Subscription | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const subscription = await stripe.subscriptions.retrieve(stripeSubscriptionId);
  const item = getBaseSubscriptionItem(subscription);
  if (!item) return null;

  return stripe.subscriptions.update(stripeSubscriptionId, {
    items: [{ id: item.id, quantity }],
    proration_behavior: 'none',
  });
}

/**
 * Syncs the Business extra-user addon subscription line item to match `extraUsers`.
 * Removes the addon item when `extraUsers` drops to 0.
 */
export async function syncExtraUserAddonQuantity(
  stripeSubscriptionId: string,
  extraUsers: number,
): Promise<Stripe.Subscription | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const desired = Math.max(0, Math.floor(extraUsers));
  const subscription = await stripe.subscriptions.retrieve(stripeSubscriptionId);
  const addonItem = subscription.items.data.find((item) => isExtraUserAddonItem(item));

  if (desired === 0) {
    if (!addonItem) return subscription;
    return stripe.subscriptions.update(stripeSubscriptionId, {
      items: [{ id: addonItem.id, deleted: true }],
      proration_behavior: 'create_prorations',
    });
  }

  const interval = getBillingIntervalFromStripeSubscription(subscription) ?? 'month';
  const addonPriceId = getExtraUserAddonPriceId(interval);
  if (!addonPriceId) {
    log.warn({ stripeSubscriptionId, interval, extraUsers: desired }, 'no extra-user addon Stripe price configured for interval');
    return null;
  }

  if (addonItem) {
    if (addonItem.quantity === desired && addonItem.price?.id === addonPriceId) {
      return subscription;
    }
    return stripe.subscriptions.update(stripeSubscriptionId, {
      items: [{ id: addonItem.id, price: addonPriceId, quantity: desired }],
      proration_behavior: 'create_prorations',
    });
  }

  return stripe.subscriptions.update(stripeSubscriptionId, {
    items: [{ price: addonPriceId, quantity: desired }],
    proration_behavior: 'create_prorations',
  });
}

export async function refundPaymentIntent(
  paymentIntentId: string,
  metadata?: Record<string, string>,
): Promise<Stripe.Refund | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  return stripe.refunds.create({
    payment_intent: paymentIntentId,
    reason: 'requested_by_customer',
    ...(metadata ? { metadata } : {}),
  });
}
