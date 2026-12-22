import { describe, expect, test } from 'bun:test';
import type Stripe from 'stripe';
import {
  StripeEventRetryableError,
  UnknownStripeTeamError,
  getStripeCustomerId,
  processStripeEvent,
  resolveSubscriptionTeam,
  type SubscriptionSyncDeps,
} from './subscriptionSync';

function subscription(overrides: Record<string, unknown> = {}): Stripe.Subscription {
  return {
    id: 'sub_1',
    metadata: {},
    customer: 'cus_1',
    ...overrides,
  } as unknown as Stripe.Subscription;
}

function deps(overrides: Partial<SubscriptionSyncDeps> = {}): SubscriptionSyncDeps {
  return {
    getTeamById: async () => null,
    getTeamByStripeCustomerId: async () => null,
    setTeamStripeCustomerId: async () => {},
    syncTeamStripeSubscription: async () => {},
    clearTeamStripeSubscription: async () => {},
    retrieveStripeSubscription: async () => null,
    ...overrides,
  } as SubscriptionSyncDeps;
}

describe('subscription team resolution', () => {
  test('prefers valid team metadata', async () => {
    const team = { id: 'team-meta' };
    const resolved = await resolveSubscriptionTeam(
      subscription({ metadata: { teamId: 'team-meta' }, customer: 'cus_missing' }),
      deps({
        getTeamById: async (id: string) => (id === 'team-meta' ? team as never : null),
      }),
    );
    expect(resolved).toBe('team-meta');
  });

  test('falls back to the Stripe customer mapping', async () => {
    const resolved = await resolveSubscriptionTeam(
      subscription({ metadata: { teamId: 'stale' }, customer: { id: 'cus_known' } }),
      deps({
        getTeamByStripeCustomerId: async (id: string) =>
          (id === 'cus_known' ? { id: 'team-customer' } as never : null),
      }),
    );
    expect(resolved).toBe('team-customer');
  });

  test('throws a retryable error when no team can be resolved', async () => {
    const error = await resolveSubscriptionTeam(
      subscription({ metadata: { teamId: 'stale' }, customer: 'cus_unknown' }),
      deps(),
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnknownStripeTeamError);
    expect(error).toBeInstanceOf(StripeEventRetryableError);
    expect((error as { retryable?: boolean }).retryable).toBe(true);
  });

  test('extracts customer ids from expanded or deleted customers', () => {
    expect(getStripeCustomerId('cus_1')).toBe('cus_1');
    expect(getStripeCustomerId({ id: 'cus_2' } as never)).toBe('cus_2');
    expect(getStripeCustomerId(null)).toBe(null);
  });
});

describe('additional credits checkout fulfillment', () => {
  const checkoutEvent = (type: Stripe.Event.Type, overrides: Record<string, unknown> = {}) => ({
    id: 'evt_credits_1',
    type,
    data: {
      object: {
        id: 'cs_test_1',
        customer: 'cus_1',
        payment_status: 'paid',
        metadata: {
          kind: 'additional_credits',
          teamId: 'team-1',
          actorUuid: 'user-1',
          credits: '150',
        },
        ...overrides,
      },
    },
  } as unknown as Stripe.Event);

  test('grants additional credits once when checkout.session.completed is paid', async () => {
    const grants: Array<{ teamId: string; amount: number; referenceId?: string; reason?: string; actorUuid?: string }> = [];
    await processStripeEvent(
      checkoutEvent('checkout.session.completed'),
      deps({
        getTeamById: async (id) => (id === 'team-1' ? { id: 'team-1' } as never : null),
        hasCreditTransactionReference: async () => false,
        grantAdditionalCreditsToTeam: async (teamId, amount, options) => {
          grants.push({
            teamId,
            amount,
            referenceId: options?.referenceId,
            reason: options?.reason,
            actorUuid: options?.actorUuid,
          });
          return { changed: true, credits: {} as never };
        },
      }),
    );

    expect(grants).toEqual([
      {
        teamId: 'team-1',
        amount: 150,
        referenceId: 'cs_test_1',
        reason: 'stripe_additional_credits_purchase',
        actorUuid: 'user-1',
      },
    ]);
  });

  test('skips duplicate grants when session reference already exists', async () => {
    let called = false;
    await processStripeEvent(
      checkoutEvent('checkout.session.completed'),
      deps({
        getTeamById: async (id) => (id === 'team-1' ? { id: 'team-1' } as never : null),
        hasCreditTransactionReference: async () => true,
        grantAdditionalCreditsToTeam: async () => {
          called = true;
          return { changed: true, credits: {} as never };
        },
      }),
    );
    expect(called).toBe(false);
  });

  test('ignores unpaid checkout sessions until async_payment_succeeded', async () => {
    let granted = 0;
    const syncDeps = deps({
      getTeamById: async (id) => (id === 'team-1' ? { id: 'team-1' } as never : null),
      hasCreditTransactionReference: async () => false,
      grantAdditionalCreditsToTeam: async () => {
        granted += 1;
        return { changed: true, credits: {} as never };
      },
    });

    await processStripeEvent(checkoutEvent('checkout.session.completed', { payment_status: 'unpaid' }), syncDeps);
    expect(granted).toBe(0);

    await processStripeEvent(checkoutEvent('checkout.session.async_payment_succeeded', { payment_status: 'paid' }), syncDeps);
    expect(granted).toBe(1);
  });
});

describe('billing email notifications', () => {
  test('emails the team manager on invoice.paid and invoice.payment_failed', async () => {
    const sent: Array<{ to: string; subject: string; text: string }> = [];
    const syncDeps = deps({
      getTeamById: async (id) => (id === 'team-1' ? { id: 'team-1', managerUuid: 'mgr-1' } as never : null),
      getUserFromUuid: async (uuid) => (uuid === 'mgr-1' ? { uuid: 'mgr-1', email: 'owner@example.com' } as never : null),
      retrieveStripeSubscription: async () => subscription({
        id: 'sub_1',
        metadata: { teamId: 'team-1' },
        items: { data: [{ price: { metadata: { tier: 'pro' }, recurring: { interval: 'month' } } }] },
      }),
      sendEmail: async (payload) => {
        sent.push({ to: payload.to, subject: payload.subject, text: payload.text ?? '' });
        return { id: 'msg-1' } as never;
      },
    });

    await processStripeEvent({
      id: 'evt_paid',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_1',
          subscription: 'sub_1',
          amount_paid: 1499,
          currency: 'aud',
          number: 'INV-001',
          hosted_invoice_url: 'https://invoice.stripe.com/i/1',
        },
      },
    } as unknown as Stripe.Event, syncDeps);

    await processStripeEvent({
      id: 'evt_failed',
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_2',
          subscription: 'sub_1',
          amount_due: 1499,
          currency: 'aud',
          number: 'INV-002',
        },
      },
    } as unknown as Stripe.Event, syncDeps);

    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({
      to: 'owner@example.com',
      subject: 'Payment succeeded for Ayphr Pro',
    });
    expect(sent[0]?.text).toContain('INV-001');
    expect(sent[1]).toMatchObject({
      to: 'owner@example.com',
      subject: 'Payment failed for Ayphr Pro',
    });
    expect(sent[1]?.text).toContain('INV-002');
  });

  test('emails the team manager on additional credits purchase without failing on email errors', async () => {
    const sent: string[] = [];
    const syncDeps = deps({
      getTeamById: async (id) => (id === 'team-1' ? { id: 'team-1', managerUuid: 'mgr-1' } as never : null),
      getUserFromUuid: async () => ({ uuid: 'mgr-1', email: 'owner@example.com' } as never),
      hasCreditTransactionReference: async () => false,
      grantAdditionalCreditsToTeam: async () => ({ changed: true, credits: {} as never }),
      sendEmail: async (payload) => {
        sent.push(payload.subject);
        throw new Error('resend down');
      },
    });

    await processStripeEvent({
      id: 'evt_credits_email',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_email_1',
          customer: 'cus_1',
          payment_status: 'paid',
          amount_total: 200,
          currency: 'aud',
          metadata: {
            kind: 'additional_credits',
            teamId: 'team-1',
            credits: '100',
          },
        },
      },
    } as unknown as Stripe.Event, syncDeps);

    expect(sent).toEqual(['Ayphr payment received: additional credits added']);
  });
});
