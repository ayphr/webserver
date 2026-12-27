import type { CreditBalance, Team, User } from '@common';
import { getCreditPeriodStart, getPlanFeatures, PLAN_NAMES, resolveCreditBalance, TRIAL_TEAM_CREDITS_CAP } from '@common';
import { getUserFromUuid } from './db';
import { getTeamById, getTeamForUser, getTeamSharedSeats } from './db/teams';
import { getCollection, trackMongoOperation, TEAMS_COLLECTION } from './db/internal';
import { mutateCreditsAtomically } from './db/creditLedger';
import { buildBillingEmail, sendEmail } from './email';
import { CLIENT_URL } from '../env';
import { createLogger } from './logger';
import { publishDataUpdateToScope } from './dataRealtime';

const log = createLogger('credits');

type CreditUser = Pick<User, 'uuid' | 'teamId'>;

function resolveTeamCreditBalance(
  team: Team | null,
  tier: Parameters<typeof resolveCreditBalance>[0],
  now: Date,
  seats: number,
): CreditBalance {
  const planAllowance = getPlanFeatures(tier).sharedMonthlyCreditsPerUser;
  const monthlyAllowanceOverride = team?.subscriptionStatus === 'trialing'
    ? Math.min(planAllowance, TRIAL_TEAM_CREDITS_CAP)
    : undefined;
  return resolveCreditBalance(
    tier,
    team?.credits,
    now,
    seats,
    monthlyAllowanceOverride !== undefined ? { monthlyAllowanceOverride } : undefined,
  );
}

async function getTeamContext(user: CreditUser) {
  const team = await getTeamForUser(user as unknown as User);
  const manager = team ? await getUserFromUuid(team.managerUuid) : null;
  const seats = team && manager ? await getTeamSharedSeats(team, manager) : 1;
  const tier = (team?.tier ?? 'free') as Parameters<typeof resolveCreditBalance>[0];
  return { team, manager, seats, tier };
}

/** Resolves the credit balance for an already-loaded user. */
export async function getCreditBalance(user: CreditUser, now: Date = new Date()): Promise<CreditBalance> {
  const { team, seats, tier } = await getTeamContext(user);
  return resolveTeamCreditBalance(team, tier, now, seats);
}

/** Loads a user and resolves their credit balance. */
export async function getCreditBalanceFromUuid(
  userUuid: string,
  now: Date = new Date(),
): Promise<CreditBalance | null> {
  const user = await getUserFromUuid(userUuid);
  if (!user) return null;
  return getCreditBalance(user, now);
}

export type CreditMutationResult = {
  credits: CreditBalance;
  /** False when the mutation was rejected or had no effect. */
  changed: boolean;
};

export type CreditMutationOptions = {
  actorUuid?: string;
  referenceId?: string;
  reason?: string;
};

/**
 * Applies a guarded atomic credit mutation. The balance check and counter
 * update happen in a single MongoDB pipeline, so concurrent streams cannot
 * both spend the same credits, and every change gets a ledger entry.
 */
async function applyCreditMutation(
  kind: 'grant' | 'hold' | 'release' | 'charge',
  userUuid: string,
  amount: number,
  now: Date,
  options?: CreditMutationOptions,
): Promise<CreditMutationResult | null> {
  const user = await getUserFromUuid(userUuid);
  if (!user) return null;

  const { team, seats, tier } = await getTeamContext(user);
  if (!team) return null;

  const balance = resolveTeamCreditBalance(team, tier, now, seats);
  const requested = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (requested <= 0) return { credits: balance, changed: false };

  const outcome = await mutateCreditsAtomically(kind, {
    teamId: team.id,
    actorUuid: userUuid,
    amount: requested,
    monthlyAllowance: balance.monthlyAllowance,
    additionalLimit: balance.additionalLimit,
    periodStart: getCreditPeriodStart(now),
    now,
    ...options,
  });

  if (!outcome.changed || !outcome.team) {
    return { credits: balance, changed: false };
  }
  const updatedBalance = resolveTeamCreditBalance(outcome.team, tier, now, seats);
  publishDataUpdateToScope(team.id, 'credits');

  if (kind === 'charge' && updatedBalance.monthlyAllowance > 0) {
    const usedRatio = updatedBalance.monthlyUsed / updatedBalance.monthlyAllowance;
    const threshold: 80 | 100 | null = usedRatio >= 1 ? 100 : usedRatio >= 0.8 ? 80 : null;
    if (threshold !== null) {
      const periodStart = getCreditPeriodStart(now);
      const prevPeriod = outcome.team.credits?.lowCreditsNotifiedPeriod
        ? new Date(outcome.team.credits.lowCreditsNotifiedPeriod).getTime()
        : null;
      const prevLevel = prevPeriod === periodStart.getTime()
        ? (outcome.team.credits?.lowCreditsNotifiedLevel ?? 0)
        : 0;
      if (threshold > prevLevel) {
        try {
          const teams = await getCollection('teams');
          trackMongoOperation('findOneAndUpdate', TEAMS_COLLECTION);
          const claimed = await teams.findOneAndUpdate(
            {
              id: team.id,
              $or: [
                { 'credits.lowCreditsNotifiedPeriod': { $ne: periodStart } },
                { 'credits.lowCreditsNotifiedLevel': { $lt: threshold } },
                { 'credits.lowCreditsNotifiedLevel': { $exists: false } },
              ],
            },
            {
              $set: {
                'credits.lowCreditsNotifiedPeriod': periodStart,
                'credits.lowCreditsNotifiedLevel': threshold,
                updatedAt: new Date(),
              },
            },
            { returnDocument: 'after' },
          );
          if (claimed) {
            const manager = await getUserFromUuid(team.managerUuid);
            if (manager?.email) {
              const planName = PLAN_NAMES[tier] ?? tier;
              const isExhausted = threshold === 100;
              const content = buildBillingEmail({
                subject: isExhausted
                  ? 'Ayphr monthly credits reached 100%'
                  : 'Ayphr monthly credits reached 80%',
                heading: isExhausted ? 'Monthly credits used up' : 'Low monthly credits',
                intro: isExhausted
                  ? `${team.name ?? 'Your team'} has used 100% of this month's ${planName} credit allowance.`
                  : `${team.name ?? 'Your team'} has used at least 80% of this month's ${planName} credit allowance.`,
                details: [
                  { label: 'Used this month', value: `${Math.round(updatedBalance.monthlyUsed).toLocaleString()} / ${updatedBalance.monthlyAllowance.toLocaleString()}` },
                  { label: 'Additional credits', value: Math.round(updatedBalance.additional).toLocaleString() },
                  { label: 'Resets on', value: updatedBalance.monthlyResetsAt.toUTCString() },
                ],
                ctaLabel: 'View credits',
                ctaUrl: `${CLIENT_URL}/dashboard/credits`,
              });
              await sendEmail({
                to: manager.email,
                subject: content.subject,
                html: content.html,
                text: content.text,
              });
            }
          }
        } catch (error) {
          log.warn({ error, teamId: team.id, threshold }, 'failed to send low credits email');
        }
      }
    }
  }

  return {
    credits: updatedBalance,
    changed: true,
  };
}

/** Adds purchased credits, capped at the user's plan limit. */
export async function addAdditionalCredits(
  userUuid: string,
  amount: number,
  now: Date = new Date(),
): Promise<CreditMutationResult | null> {
  return applyCreditMutation('grant', userUuid, amount, now, {
    reason: 'additional_credits_granted',
  });
}

/** Adds additional credits directly to a team, capped at the team's plan limit. */
export async function grantAdditionalCreditsToTeam(
  teamId: string,
  amount: number,
  options: CreditMutationOptions = {},
  now: Date = new Date(),
): Promise<CreditMutationResult | null> {
  const team = await getTeamById(teamId);
  if (!team) return null;

  const manager = await getUserFromUuid(team.managerUuid);
  const seats = manager ? await getTeamSharedSeats(team, manager) : 1;
  const tier = (team.tier ?? 'free') as Parameters<typeof resolveCreditBalance>[0];
  const balance = resolveTeamCreditBalance(team, tier, now, seats);
  const requested = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (requested <= 0) return { credits: balance, changed: false };

  const outcome = await mutateCreditsAtomically('grant', {
    teamId: team.id,
    actorUuid: options.actorUuid,
    amount: requested,
    monthlyAllowance: balance.monthlyAllowance,
    additionalLimit: balance.additionalLimit,
    periodStart: getCreditPeriodStart(now),
    now,
    referenceId: options.referenceId,
    reason: options.reason ?? 'additional_credits_granted',
  });

  if (!outcome.changed || !outcome.team) {
    return { credits: balance, changed: false };
  }
  publishDataUpdateToScope(team.id, 'credits');
  return {
    credits: resolveTeamCreditBalance(outcome.team, tier, now, seats),
    changed: true,
  };
}

/**
 * Reserves credits for pending work. Held credits are still owned by the user
 * but are removed from the spendable balance until released.
 */
export async function holdCredits(
  userUuid: string,
  amount: number,
  now: Date = new Date(),
  options?: CreditMutationOptions,
): Promise<CreditMutationResult | null> {
  return applyCreditMutation('hold', userUuid, amount, now, options);
}

/** Releases held credits so they can be spent again. */
export async function releaseCredits(
  userUuid: string,
  amount: number,
  now: Date = new Date(),
  options?: CreditMutationOptions,
): Promise<CreditMutationResult | null> {
  return applyCreditMutation('release', userUuid, amount, now, options);
}

/**
 * Spends credits, using the monthly allowance first and additional credits
 * second. Returns `changed: false` when the user cannot afford the cost.
 */
export async function consumeCredits(
  userUuid: string,
  amount: number,
  now: Date = new Date(),
  options?: CreditMutationOptions,
): Promise<CreditMutationResult | null> {
  return applyCreditMutation('charge', userUuid, amount, now, options);
}

const RELEASE_ATTEMPTS = 3;
const CHARGE_ATTEMPTS = 3;

/**
 * Settles an assistant hold into an actual charge. Returns the number of
 * credits charged, or `-1` when settlement could not be completed. A failed
 * settlement must never be reported to the client as a successful stream: the
 * held credits would otherwise stay reserved forever.
 */
export async function settleCreditHold(
  userUuid: string,
  heldCredits: number,
  chargeCredits: number,
  options: CreditMutationOptions = {},
  now: Date = new Date(),
): Promise<number> {
  const held = Number.isFinite(heldCredits) ? Math.max(0, heldCredits) : 0;
  const requested = Number.isFinite(chargeCredits) ? Math.max(0, chargeCredits) : 0;
  const cost = Math.min(held, requested);

  if (held <= 0) return cost > 0 ? -1 : 0;

  let released = false;
  for (let attempt = 0; attempt < RELEASE_ATTEMPTS; attempt += 1) {
    const result = await releaseCredits(userUuid, held, now, {
      ...options,
      reason: options.reason ?? 'assistant_stream_release',
    });
    if (result?.changed) {
      released = true;
      break;
    }
  }
  if (!released) {
    log.warn({ userUuid, referenceId: options.referenceId }, 'failed to release assistant credit hold');
    return -1;
  }

  if (cost <= 0) return 0;

  for (let attempt = 0; attempt < CHARGE_ATTEMPTS; attempt += 1) {
    const result = await consumeCredits(userUuid, cost, now, {
      ...options,
      reason: options.reason ?? 'assistant_stream_charge',
    });
    if (result?.changed) return cost;
    log.warn(
      { userUuid, attempt, referenceId: options.referenceId },
      'assistant credit charge was rejected after releasing its hold',
    );
    // Do not release again. Holds are stored as an aggregate `onHold` amount,
    // so a second release could consume another stream's reservation.
  }
  return -1;
}
