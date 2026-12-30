import { randomUUID } from 'node:crypto';
import {
  CREDIT_TIMEZONE,
  CREDIT_TRANSACTION_RECENT_DAYS,
  CREDIT_TRANSACTION_RETENTION_DAYS,
  type CreditTransaction,
  type CreditTransactionsPayload,
  type CreditTransactionsQuery,
  type Team,
} from '@common';
import {
  CREDIT_TRANSACTIONS_COLLECTION,
  getCollection,
  log,
  normalizeDateValues,
  TEAMS_COLLECTION,
  trackMongoOperation,
} from './internal';
import { incrementTeamCreditsSpent } from './teamStats';

export type CreditMutationKind = 'grant' | 'hold' | 'release' | 'charge' | 'settle';

export type CreditMutationContext = {
  teamId: string;
  /** Plan allowance for the current month, multiplied by shared seats. */
  monthlyAllowance: number;
  additionalLimit: number;
  /** Current Sydney-month start, used for the lazy monthly reset. */
  periodStart: Date;
  now: Date;
  amount: number;
  /** Used only when kind === 'settle': hold amount released atomically with charging `amount`. */
  releaseAmount?: number;
  actorUuid?: string;
  referenceId?: string;
  reason?: string;
};

export type CreditMutationPlan = {
  /** Includes an `$expr` guard so insufficient balances cannot be committed. */
  filter: Record<string, unknown>;
  update: Array<Record<string, unknown>>;
};

const monthFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CREDIT_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
});

/** Month key matching the `$dateToString` format used in the Mongo pipeline. */
export const creditMonthKey = (date: Date): string => {
  const parts = Object.fromEntries(
    monthFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}`;
};

const expr = {
  storedPeriod: { $ifNull: ['$credits.periodStart', new Date(0)] },
  monthlyUsed: (currentKey: string) => ({
    $cond: [
      {
        $eq: [
          { $dateToString: { date: { $ifNull: ['$credits.periodStart', new Date(0)] }, format: '%Y-%m', timezone: CREDIT_TIMEZONE } },
          currentKey,
        ],
      },
      { $ifNull: ['$credits.monthlyUsed', 0] },
      0,
    ],
  }),
  onHold: { $ifNull: ['$credits.onHold', 0] },
  additional: { $ifNull: ['$credits.additional', 0] },
};

const max = (left: unknown, right: unknown) => ({ $max: [left, right] });
const subtract = (left: unknown, right: unknown) => ({ $subtract: [left, right] });
const add = (left: unknown, right: unknown) => ({ $add: [left, right] });

/**
 * Builds a single guarded `findOneAndUpdate` pipeline. The guard and the new
 * counters are evaluated atomically by MongoDB, removing the read-modify-write
 * race in the previous credit helpers.
 *
 * Unlike the legacy helpers, requests that exceed the balance are rejected
 * instead of being silently capped. Callers already treat `changed: false` as
 * insufficient credits, so this makes the outcome explicit.
 */
export function buildCreditMutation(
  kind: CreditMutationKind,
  context: CreditMutationContext,
): CreditMutationPlan {
  const amount = Math.max(0, Number.isFinite(context.amount) ? context.amount : 0);
  const currentKey = creditMonthKey(context.periodStart);
  const monthlyUsed = expr.monthlyUsed(currentKey);
  const monthlyRemaining = max(0, subtract(context.monthlyAllowance, monthlyUsed));
  const available = max(0, subtract(add(monthlyRemaining, expr.additional), expr.onHold));

  let guard: Record<string, unknown>;
  let nextMonthlyUsed: unknown = monthlyUsed;
  let nextAdditional: unknown = expr.additional;
  let nextOnHold: unknown = expr.onHold;

  switch (kind) {
    case 'grant':
      guard = { $lte: [add(expr.additional, amount), context.additionalLimit] };
      nextAdditional = add(expr.additional, amount);
      break;
    case 'hold':
      guard = { $gte: [available, amount] };
      nextOnHold = add(expr.onHold, amount);
      break;
    case 'release':
      guard = { $gte: [expr.onHold, amount] };
      nextOnHold = subtract(expr.onHold, amount);
      break;
    case 'charge': {
      guard = { $gte: [available, amount] };
      const fromMonthly = { $min: [amount, monthlyRemaining] };
      nextMonthlyUsed = add(monthlyUsed, fromMonthly);
      nextAdditional = subtract(expr.additional, subtract(amount, fromMonthly));
      break;
    }
    case 'settle': {
      const releaseAmount = Math.max(0, Number.isFinite(context.releaseAmount) ? (context.releaseAmount ?? 0) : 0);
      const availableAfterRelease = max(0, subtract(add(monthlyRemaining, expr.additional), subtract(expr.onHold, releaseAmount)));
      guard = {
        $and: [
          { $gte: [expr.onHold, releaseAmount] },
          { $gte: [availableAfterRelease, amount] },
        ],
      };
      nextOnHold = subtract(expr.onHold, releaseAmount);
      const fromMonthly = { $min: [amount, monthlyRemaining] };
      nextMonthlyUsed = add(monthlyUsed, fromMonthly);
      nextAdditional = subtract(expr.additional, subtract(amount, fromMonthly));
      break;
    }
  }

  return {
    filter: { id: context.teamId, $expr: guard },
    update: [
      {
        $set: {
          credits: {
            periodStart: context.periodStart,
            monthlyUsed: nextMonthlyUsed,
            additional: nextAdditional,
            onHold: nextOnHold,
          },
          updatedAt: context.now,
        },
      },
    ],
  };
}

export type CreditMutationOutcome = {
  changed: boolean;
  team: Team | null;
};

/** Applies the guarded mutation and writes its immutable ledger entry. */
export async function mutateCreditsAtomically(
  kind: CreditMutationKind,
  context: CreditMutationContext,
): Promise<CreditMutationOutcome> {
  const amount = Math.max(0, Number.isFinite(context.amount) ? context.amount : 0);
  const releaseAmount = Math.max(0, Number.isFinite(context.releaseAmount) ? (context.releaseAmount ?? 0) : 0);
  if (kind === 'settle' ? (amount <= 0 && releaseAmount <= 0) : amount <= 0) {
    return { changed: false, team: null };
  }

  const plan = buildCreditMutation(kind, context);
  const teams = await getCollection('teams');
  trackMongoOperation('findOneAndUpdate', TEAMS_COLLECTION);
  const updated = await teams.findOneAndUpdate(plan.filter, plan.update, {
    returnDocument: 'after',
  }) as Team | null;
  if (!updated) return { changed: false, team: null };

  const ledgerKind: CreditTransaction['kind'] = kind === 'settle' ? (amount > 0 ? 'charge' : 'release') : kind;
  const ledger: CreditTransaction = {
    id: randomUUID(),
    teamId: context.teamId,
    ...(context.actorUuid ? { actorUuid: context.actorUuid } : {}),
    kind: ledgerKind,
    amount: kind === 'settle' && amount <= 0 ? releaseAmount : amount,
    monthlyUsed: updated.credits?.monthlyUsed ?? 0,
    additional: updated.credits?.additional ?? 0,
    onHold: updated.credits?.onHold ?? 0,
    ...(context.referenceId ? { referenceId: context.referenceId } : {}),
    ...(context.reason ? { reason: context.reason } : {}),
    createdAt: context.now,
  };

  try {
    const transactions = await getCollection('creditTransactions');
    trackMongoOperation('insertOne', CREDIT_TRANSACTIONS_COLLECTION);
    await transactions.insertOne(normalizeDateValues(ledger) as CreditTransaction);
  } catch (error) {
    // The balance update commits first; a failed ledger insert must not roll
    // back a charge that the caller may have already reported as successful.
    log.warn({ error, teamId: context.teamId, kind }, 'failed to record credit transaction');
  }

  if (kind === 'charge' || (kind === 'settle' && amount > 0)) {
    try {
      await incrementTeamCreditsSpent(context.teamId, amount, context.now);
    } catch (error) {
      log.warn({ error, teamId: context.teamId, amount }, 'failed to increment team credits spent stat');
    }
  }

  return { changed: true, team: updated };
}

/** Returns true if a ledger entry already exists for the given team, referenceId, and kind. */
export async function hasCreditTransactionReference(
  teamId: string,
  referenceId: string,
  kind: CreditTransaction['kind'] = 'grant',
): Promise<boolean> {
  const transactions = await getCollection('creditTransactions');
  trackMongoOperation('findOne', CREDIT_TRANSACTIONS_COLLECTION);
  const existing = await transactions.findOne(
    { teamId, referenceId, kind },
    { projection: { _id: 1 } },
  );
  return existing !== null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Returns paginated, filterable, searchable credit transactions for a team within the 90-day retention window. */
export async function listCreditTransactions(
  teamId: string,
  query: CreditTransactionsQuery = {},
  now: Date = new Date(),
): Promise<CreditTransactionsPayload> {
  const transactions = await getCollection('creditTransactions');
  const limit = Math.min(100, Math.max(1, Math.floor(query.limit ?? 20)));
  const requestedPage = Math.max(1, Math.floor(query.page ?? 1));
  const window = query.window === 'archive' ? 'archive' : 'recent';

  const recentCutoff = new Date(now.getTime() - CREDIT_TRANSACTION_RECENT_DAYS * DAY_MS);
  const retentionCutoff = new Date(now.getTime() - CREDIT_TRANSACTION_RETENTION_DAYS * DAY_MS);

  const filter: Record<string, unknown> = {
    teamId,
    createdAt: window === 'archive'
      ? { $gte: retentionCutoff, $lt: recentCutoff }
      : { $gte: recentCutoff },
  };

  if (query.kind && query.kind !== 'all') {
    filter.kind = query.kind;
  }

  const search = query.q?.trim();
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [
      { reason: regex },
      { referenceId: regex },
      { id: regex },
      { kind: regex },
    ];
  }

  trackMongoOperation('countDocuments', CREDIT_TRANSACTIONS_COLLECTION);
  const total = await transactions.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const skip = (page - 1) * limit;

  trackMongoOperation('find', CREDIT_TRANSACTIONS_COLLECTION);
  const items = await transactions
    .find(filter, { projection: { _id: 0 } })
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray() as CreditTransaction[];

  return {
    transactions: items,
    total,
    page,
    limit,
    totalPages,
    retentionDays: CREDIT_TRANSACTION_RETENTION_DAYS,
    recentDays: CREDIT_TRANSACTION_RECENT_DAYS,
  };
}
