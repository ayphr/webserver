import type { PlanTier } from './plans';

/**
 * Credit state stored on a team document (shared by all members).
 *
 * `monthlyUsed` only applies to the calendar month (in the server's timezone)
 * recorded in `periodStart`.
 * `additional` and `onHold` are not tied to a period and persist across resets.
 */
export type TeamCredits = {
  periodStart?: Date | null;
  monthlyUsed: number;
  additional: number;
  onHold: number;
};

/** A fully resolved credit balance for the team's current plan. */
export type CreditBalance = {
  plan: PlanTier;
  /** IANA timezone the monthly reset boundary is based on. */
  timezone: string;
  /** Credits granted by the plan each month. */
  monthlyAllowance: number;
  /** Credits consumed from this month's allowance. */
  monthlyUsed: number;
  /** Allowance remaining for this month. */
  monthlyRemaining: number;
  /** When the monthly allowance next resets. */
  monthlyResetsAt: Date;
  /** Purchased credits that carry over between months. */
  additional: number;
  /** Maximum additional credits the plan allows. */
  additionalLimit: number;
  /** How many more additional credits can still be bought. */
  additionalCapacity: number;
  /** Credits reserved for pending work; owned but not spendable. */
  onHold: number;
  /** Monthly remaining plus additional credits, before holds. */
  total: number;
  /** Credits that can be spent right now. */
  available: number;
};

export const ADDITIONAL_CREDIT_PRICE_CENTS = 2;
export const ADDITIONAL_CREDIT_MIN_PURCHASE = 25;
export const ADDITIONAL_CREDIT_CURRENCY = 'aud';

export type CreditsMePayload = {
  credits: CreditBalance;
};

export type CreditsCheckoutPayload = {
  url: string;
};

export type CreditTransactionsPayload = {
  transactions: CreditTransaction[];
};

/** Immutable audit record for every atomic credit balance mutation. */
export type CreditTransaction = {
  id: string;
  teamId: string;
  /** User that triggered the mutation, when known. */
  actorUuid?: string;
  kind: 'grant' | 'hold' | 'release' | 'charge';
  /** Positive credit amount moved by this transaction. */
  amount: number;
  /** Stored counters immediately after the mutation. */
  monthlyUsed: number;
  additional: number;
  onHold: number;
  /** Client stream/request or billing reference, when available. */
  referenceId?: string;
  reason?: string;
  createdAt: Date;
};