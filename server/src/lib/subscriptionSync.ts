import type Stripe from 'stripe';
import { PLAN_NAMES } from '@common';
import { CLIENT_URL } from '../env';
import {
  getTeamById,
  getTeamByStripeCustomerId,
  setTeamStripeCustomerId,
} from './db/teams';
import { getUserFromUuid } from './db/users';
import {
  clearTeamStripeSubscription,
  syncTeamStripeSubscription,
} from './teamBillingSync';
import {
  getBillingIntervalFromStripeSubscription,
  refundPaymentIntent,
  resolveTierFromStripeSubscription,
  retrieveStripeSubscription,
} from './stripe';
import { grantAdditionalCreditsToTeam } from './credits';
import { hasCreditTransactionReference } from './db/creditLedger';
import { buildBillingEmail, sendEmail, type BillingEmailParams } from './email';
import { createLogger } from './logger';

const log = createLogger('subscription-sync');

/**
 * Marks an event that cannot be applied yet. The webhook route leaves such an
 * events unrecorded so Stripe retries it after reconciliation (for example,
 * after the team metadata or customer mapping has been repaired).
 */
export class StripeEventRetryableError extends Error {
  readonly retryable = true;
  readonly reason: string;

  constructor(reason: string) {
    super(`Stripe event cannot be processed yet: ${reason}`);
    this.name = 'StripeEventRetryableError';
    this.reason = reason;
  }
}

export class UnknownStripeTeamError extends StripeEventRetryableError {
  constructor(reference: string) {
    super(`no team could be resolved for ${reference}`);
    this.name = 'UnknownStripeTeamError';
  }
}

export function getStripeCustomerId(
  customer: string | Stripe.Customer | Stripe.DeletedCustomer | null,
): string | null {
  if (!customer) return null;
  return typeof customer === 'string' ? customer : customer.id;
}

/** Injectable seams so event handling can be tested without Stripe or Mongo. */
export type SubscriptionSyncDeps = {
  getTeamById: typeof getTeamById;
  getTeamByStripeCustomerId: typeof getTeamByStripeCustomerId;
  setTeamStripeCustomerId: typeof setTeamStripeCustomerId;
  syncTeamStripeSubscription: typeof syncTeamStripeSubscription;
  clearTeamStripeSubscription: typeof clearTeamStripeSubscription;
  retrieveStripeSubscription: typeof retrieveStripeSubscription;
  grantAdditionalCreditsToTeam?: typeof grantAdditionalCreditsToTeam;
  hasCreditTransactionReference?: typeof hasCreditTransactionReference;
  refundPaymentIntent?: typeof refundPaymentIntent;
  getUserFromUuid?: typeof getUserFromUuid;
  sendEmail?: typeof sendEmail;
};

const defaultDeps: SubscriptionSyncDeps = {
  getTeamById,
  getTeamByStripeCustomerId,
  setTeamStripeCustomerId,
  syncTeamStripeSubscription,
  clearTeamStripeSubscription,
  retrieveStripeSubscription,
};

function formatStripeAmount(amount: number | null | undefined, currency: string | null | undefined): string | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  const code = (currency || 'aud').toUpperCase();
  try {
    return new Intl.NumberFormat('en-AU', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount / 100);
  } catch {
    return `${(amount / 100).toFixed(2)} ${code}`;
  }
}

function billingSettingsUrl(): string {
  return `${CLIENT_URL}/dashboard/team?tab=settings`;
}

async function sendTeamBillingEmail(
  teamId: string,
  emailParams: BillingEmailParams,
  deps: SubscriptionSyncDeps,
): Promise<void> {
  try {
    const team = await deps.getTeamById(teamId);
    if (!team?.managerUuid) return;
    const getUser = deps.getUserFromUuid ?? getUserFromUuid;
    const manager = await getUser(team.managerUuid);
    if (!manager?.email) return;
    const content = buildBillingEmail(emailParams);
    const dispatch = deps.sendEmail ?? sendEmail;
    await dispatch({
      to: manager.email,
      subject: content.subject,
      html: content.html,
      text: content.text,
    });
  } catch (error) {
    // Email delivery is best effort and must never fail or retry a Stripe webhook.
    log.warn({ error, teamId, subject: emailParams.subject }, 'failed to send billing email');
  }
}

export async function resolveSubscriptionTeam(
  subscription: Stripe.Subscription,
  deps: SubscriptionSyncDeps = defaultDeps,
): Promise<string> {
  const metadataTeamId = typeof subscription.metadata?.teamId === 'string'
    ? subscription.metadata.teamId.trim()
    : '';
  if (metadataTeamId && await deps.getTeamById(metadataTeamId)) {
    return metadataTeamId;
  }

  const customerId = getStripeCustomerId(subscription.customer);
  if (customerId) {
    const team = await deps.getTeamByStripeCustomerId(customerId);
    if (team) return team.id;
  }

  throw new UnknownStripeTeamError(
    `subscription ${subscription.id}${metadataTeamId ? ` (teamId=${metadataTeamId})` : ''}`,
  );
}

async function syncSubscription(
  subscription: Stripe.Subscription,
  deps: SubscriptionSyncDeps,
  eventType?: Stripe.Event.Type,
): Promise<void> {
  const teamId = await resolveSubscriptionTeam(subscription, deps);
  await deps.syncTeamStripeSubscription(teamId, subscription);
  log.info(
    { teamId, stripeSubscriptionId: subscription.id, status: subscription.status },
    'synced team Stripe subscription',
  );

  const tier = resolveTierFromStripeSubscription(subscription);
  const planName = tier ? PLAN_NAMES[tier] : 'Paid';
  const interval = getBillingIntervalFromStripeSubscription(subscription);

  if (eventType === 'customer.subscription.created') {
    const details = [{ label: 'Plan', value: planName }];
    if (interval) details.push({ label: 'Billing', value: interval === 'year' ? 'Yearly' : 'Monthly' });
    const intro = subscription.status === 'trialing'
      ? `Your ${planName} trial has started. You can manage your plan and billing details anytime.`
      : `Your ${planName} subscription is now active. Thank you for supporting Ayphr.`;
    await sendTeamBillingEmail(
      teamId,
      {
        subject: `Your Ayphr ${planName} subscription has started`,
        heading: `${planName} plan active`,
        intro,
        details,
        ctaLabel: 'Manage billing',
        ctaUrl: billingSettingsUrl(),
      },
      deps,
    );
  } else if (eventType === 'customer.subscription.paused') {
    await sendTeamBillingEmail(
      teamId,
      {
        subject: `Your Ayphr ${planName} subscription is paused`,
        heading: 'Subscription paused',
        intro: `Your ${planName} subscription has been paused.`,
        details: [{ label: 'Plan', value: planName }],
        ctaLabel: 'Manage billing',
        ctaUrl: billingSettingsUrl(),
      },
      deps,
    );
  } else if (eventType === 'customer.subscription.resumed') {
    await sendTeamBillingEmail(
      teamId,
      {
        subject: `Your Ayphr ${planName} subscription has resumed`,
        heading: 'Subscription resumed',
        intro: `Your ${planName} subscription is active again.`,
        details: [{ label: 'Plan', value: planName }],
        ctaLabel: 'Manage billing',
        ctaUrl: billingSettingsUrl(),
      },
      deps,
    );
  }
}

async function removeSubscription(
  subscription: Stripe.Subscription,
  deps: SubscriptionSyncDeps,
): Promise<void> {
  const teamId = await resolveSubscriptionTeam(subscription, deps);
  await deps.clearTeamStripeSubscription(teamId, subscription.id);
  log.info({ teamId, stripeSubscriptionId: subscription.id }, 'removed team Stripe subscription');

  const tier = resolveTierFromStripeSubscription(subscription);
  const planName = tier ? PLAN_NAMES[tier] : 'paid';
  await sendTeamBillingEmail(
    teamId,
    {
      subject: 'Your Ayphr subscription has been canceled',
      heading: 'Subscription canceled',
      intro: `Your ${planName} subscription has been canceled and your team has moved to the Free plan.`,
      details: [{ label: 'Current plan', value: PLAN_NAMES.free }],
      ctaLabel: 'View plans',
      ctaUrl: billingSettingsUrl(),
    },
    deps,
  );
}

async function syncCheckoutSession(
  session: Stripe.Checkout.Session,
  deps: SubscriptionSyncDeps,
): Promise<void> {
  const customerId = getStripeCustomerId(session.customer);
  const teamId = typeof session.metadata?.teamId === 'string' ? session.metadata.teamId.trim() : '';
  if (!teamId || !await deps.getTeamById(teamId)) {
    // Reconciliation note: checkout sessions are always created with a teamId;
    // a missing/stale one means the Stripe metadata needs repair.
    throw new UnknownStripeTeamError(`checkout session ${session.id}`);
  }

  if (customerId && !(await deps.getTeamByStripeCustomerId(customerId))) {
    await deps.setTeamStripeCustomerId(teamId, customerId);
  }

  const creditsKind = session.metadata?.kind === 'additional_credits';
  if (creditsKind) {
    if (session.payment_status !== 'paid') return;
    const rawCredits = Number(session.metadata?.credits ?? 0);
    const creditsAmount = Number.isFinite(rawCredits) ? Math.floor(rawCredits) : 0;
    if (creditsAmount <= 0) {
      log.warn({ sessionId: session.id, teamId }, 'additional credits checkout missing valid credit amount');
      return;
    }
    const hasRef = deps.hasCreditTransactionReference ?? hasCreditTransactionReference;
    if (await hasRef(teamId, session.id, 'grant')) {
      return;
    }
    const actorUuid = typeof session.metadata?.actorUuid === 'string' && session.metadata.actorUuid.trim()
      ? session.metadata.actorUuid.trim()
      : undefined;
    const grantCredits = deps.grantAdditionalCreditsToTeam ?? grantAdditionalCreditsToTeam;
    const result = await grantCredits(teamId, creditsAmount, {
      actorUuid,
      referenceId: session.id,
      reason: 'stripe_additional_credits_purchase',
    });
    if (!result?.changed) {
      log.warn({ sessionId: session.id, teamId, creditsAmount }, 'additional credits grant was rejected (plan limit or missing team)');
      const paymentIntentId = typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id;
      let refunded = false;
      if (paymentIntentId) {
        try {
          const refund = deps.refundPaymentIntent ?? refundPaymentIntent;
          const refundResult = await refund(paymentIntentId, {
            reason: 'additional_credits_grant_rejected',
            sessionId: session.id,
            teamId,
            credits: String(creditsAmount),
          });
          refunded = Boolean(refundResult);
          if (refunded) {
            log.info({ sessionId: session.id, teamId, paymentIntentId, refundId: refundResult?.id }, 'refunded rejected additional credits purchase');
          } else {
            log.warn({ sessionId: session.id, teamId, paymentIntentId }, 'could not auto-refund rejected additional credits purchase (Stripe unavailable)');
          }
        } catch (error) {
          log.error({ error, sessionId: session.id, teamId, paymentIntentId }, 'failed to auto-refund rejected additional credits purchase');
        }
      } else {
        log.warn({ sessionId: session.id, teamId }, 'rejected additional credits checkout had no payment_intent to refund');
      }

      const amountFormatted = formatStripeAmount(session.amount_total, session.currency);
      const details = [
        { label: 'Credits requested', value: creditsAmount.toLocaleString() },
        { label: 'Refund status', value: refunded ? 'Refund initiated' : 'Pending manual review' },
      ];
      if (amountFormatted) details.push({ label: 'Amount', value: amountFormatted });

      await sendTeamBillingEmail(
        teamId,
        {
          subject: refunded
            ? 'Ayphr credits purchase refunded'
            : 'Action needed: Ayphr credits purchase could not be applied',
          heading: refunded ? 'Purchase refunded' : 'Credits could not be added',
          intro: refunded
            ? `We couldn't add ${creditsAmount.toLocaleString()} additional credits to your team (for example, your plan's additional credit limit was reached), so we have automatically issued a refund to your payment method.`
            : `We received your payment for ${creditsAmount.toLocaleString()} additional credits, but we couldn't apply them to your team (for example, your plan's additional credit limit was reached). Please contact support so we can refund this payment.`,
          details,
          ctaLabel: 'View credits',
          ctaUrl: `${CLIENT_URL}/dashboard/credits`,
        },
        deps,
      );
      return;
    }

    const amountFormatted = formatStripeAmount(session.amount_total, session.currency);
    const details = [{ label: 'Credits added', value: creditsAmount.toLocaleString() }];
    if (amountFormatted) details.push({ label: 'Amount paid', value: amountFormatted });
    await sendTeamBillingEmail(
      teamId,
      {
        subject: 'Ayphr payment received: additional credits added',
        heading: 'Payment received',
        intro: `Thanks for your purchase. ${creditsAmount.toLocaleString()} additional credits have been added to your team.`,
        details,
        ctaLabel: 'View credits',
        ctaUrl: `${CLIENT_URL}/dashboard/credits`,
      },
      deps,
    );
    return;
  }

  const subscriptionId = typeof session.subscription === 'string'
    ? session.subscription
    : session.subscription?.id;
  if (!subscriptionId) return;

  const subscription = await deps.retrieveStripeSubscription(subscriptionId);
  if (!subscription) {
    throw new UnknownStripeTeamError(`subscription ${subscriptionId} referenced by checkout ${session.id}`);
  }
  await syncSubscription(subscription, deps);
}

async function syncInvoice(
  invoice: Stripe.Invoice,
  deps: SubscriptionSyncDeps,
  eventType: 'invoice.paid' | 'invoice.payment_failed',
): Promise<void> {
  const invoiceWithSubscription = invoice as Stripe.Invoice & {
    subscription?: string | Stripe.Subscription | null;
    parent?: { subscription_details?: { subscription?: string | Stripe.Subscription | null } } | null;
  };
  const subscriptionRef =
    invoiceWithSubscription.subscription ??
    invoiceWithSubscription.parent?.subscription_details?.subscription;
  const subscriptionId = typeof subscriptionRef === 'string'
    ? subscriptionRef
    : subscriptionRef?.id;
  // Non-subscription invoices have no team to sync.
  if (!subscriptionId) return;

  const subscription = await deps.retrieveStripeSubscription(subscriptionId);
  if (!subscription) {
    throw new UnknownStripeTeamError(`subscription ${subscriptionId} referenced by invoice ${invoice.id}`);
  }
  const teamId = await resolveSubscriptionTeam(subscription, deps);
  await deps.syncTeamStripeSubscription(teamId, subscription);
  log.info(
    { teamId, stripeSubscriptionId: subscription.id, status: subscription.status },
    'synced team Stripe subscription',
  );

  const tier = resolveTierFromStripeSubscription(subscription);
  const planName = tier ? PLAN_NAMES[tier] : 'Subscription';

  if (eventType === 'invoice.paid') {
    const amountPaid = formatStripeAmount(invoice.amount_paid, invoice.currency);
    const details = [{ label: 'Plan', value: planName }];
    if (amountPaid) details.push({ label: 'Amount paid', value: amountPaid });
    if (invoice.number) details.push({ label: 'Invoice', value: invoice.number });
    await sendTeamBillingEmail(
      teamId,
      {
        subject: `Payment succeeded for Ayphr ${planName}`,
        heading: 'Payment succeeded',
        intro: `We received your payment for your Ayphr ${planName} subscription. Thank you!`,
        details,
        ctaLabel: invoice.hosted_invoice_url ? 'View invoice' : 'Manage billing',
        ctaUrl: invoice.hosted_invoice_url || billingSettingsUrl(),
      },
      deps,
    );
  } else {
    const amountDue = formatStripeAmount(invoice.amount_due, invoice.currency);
    const details = [{ label: 'Plan', value: planName }];
    if (amountDue) details.push({ label: 'Amount due', value: amountDue });
    if (invoice.number) details.push({ label: 'Invoice', value: invoice.number });
    await sendTeamBillingEmail(
      teamId,
      {
        subject: `Payment failed for Ayphr ${planName}`,
        heading: 'Payment failed',
        intro: `We couldn't process your payment for your Ayphr ${planName} subscription. Please update your payment method to avoid interruption.`,
        details,
        ctaLabel: 'Update payment method',
        ctaUrl: billingSettingsUrl(),
      },
      deps,
    );
  }
}

export async function processStripeEvent(
  event: Stripe.Event,
  deps: SubscriptionSyncDeps = defaultDeps,
): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await syncCheckoutSession(event.data.object as Stripe.Checkout.Session, deps);
      break;
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.resumed':
    case 'customer.subscription.paused':
      await syncSubscription(event.data.object as Stripe.Subscription, deps, event.type);
      break;
    case 'customer.subscription.deleted':
      await removeSubscription(event.data.object as Stripe.Subscription, deps);
      break;
    case 'invoice.paid':
    case 'invoice.payment_failed':
      await syncInvoice(event.data.object as Stripe.Invoice, deps, event.type);
      break;
    default:
      break;
  }
}
