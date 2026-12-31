import type {
  PlanTier,
  RolloutStrategy,
  RolloutStrategyMetadata,
  RolloutStrategyType,
} from '@common';

export const ALL_TIERS: PlanTier[] = ['free', 'plus', 'pro', 'business'];
export const ALL_SUB_STATUSES = ['free', 'trialing', 'active', 'past_due', 'canceled', 'unpaid'] as const;

export function formatStrategySummary(
  strategy: RolloutStrategy,
  strategies: readonly RolloutStrategyMetadata[],
): string {
  const meta = strategies.find((s) => s.type === strategy.type);
  const label = meta?.title ?? strategy.type;
  switch (strategy.type) {
    case 'instant':
      return label;
    case 'scheduled':
      return `${label} (${strategy.startsAt.slice(0, 16)}${strategy.endsAt ? ` → ${strategy.endsAt.slice(0, 16)}` : ''})`;
    case 'descending_value':
    case 'ascending_value': {
      const cfg = strategy.config;
      if (cfg.mode === 'manual') return `${label} · manual stage ${cfg.currentStage ?? 1}/4`;
      if (cfg.mode === 'auto_step') return `${label} · auto every ${cfg.stepDurationHours ?? 24}h`;
      return `${label} · tier schedule`;
    }
    case 'percentage':
      return `${label} · ${strategy.targetPercent}%`;
    case 'tier_filter':
      return `${label} · ${strategy.mode}: ${strategy.tiers.join(', ') || 'none'}`;
    case 'team_list':
      return `${label} · ${strategy.mode}: ${strategy.teamIds.length} team(s)`;
    case 'user_list':
      return `${label} · ${strategy.mode}: ${strategy.userUuids.length} user(s)`;
    case 'role_filter':
      return `${label} · ${strategy.roles.join(', ')}`;
    case 'seat_count':
      return `${label} · ${strategy.minSeats ?? 0}–${strategy.maxSeats ?? '∞'} seats`;
    case 'account_age':
      return `${label} · ${strategy.subject} ${strategy.minDays ?? 0}–${strategy.maxDays ?? '∞'}d`;
    case 'subscription_status':
      return `${label} · ${strategy.statuses.join(', ')}`;
    case 'credit_balance':
      return `${label} · ${strategy.minAvailable ?? 0}–${strategy.maxAvailable ?? '∞'}`;
    case 'composite':
      return `${label} · ${strategy.operator} (${strategy.rules.length} rules)`;
  }
}

export function defaultStrategyForType(type: RolloutStrategyType): RolloutStrategy {
  switch (type) {
    case 'instant':
      return { type: 'instant' };
    case 'scheduled':
      return { type: 'scheduled', startsAt: new Date().toISOString() };
    case 'descending_value':
      return { type: 'descending_value', config: { mode: 'manual', currentStage: 1, withinTierPercent: 100 } };
    case 'ascending_value':
      return { type: 'ascending_value', config: { mode: 'manual', currentStage: 1, withinTierPercent: 100 } };
    case 'percentage':
      return { type: 'percentage', targetPercent: 10 };
    case 'tier_filter':
      return { type: 'tier_filter', tiers: ['business', 'pro'], mode: 'include' };
    case 'team_list':
      return { type: 'team_list', teamIds: [], mode: 'include' };
    case 'user_list':
      return { type: 'user_list', userUuids: [], mode: 'include' };
    case 'role_filter':
      return { type: 'role_filter', roles: ['staff'] };
    case 'seat_count':
      return { type: 'seat_count', minSeats: 1 };
    case 'account_age':
      return { type: 'account_age', subject: 'team', minDays: 0 };
    case 'subscription_status':
      return { type: 'subscription_status', statuses: ['active'] };
    case 'credit_balance':
      return { type: 'credit_balance', minAvailable: 0 };
    case 'composite':
      return { type: 'composite', operator: 'AND', rules: [{ type: 'instant' }] };
  }
}

export function formatFlagValue(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return value.length > 36 ? `"${value.slice(0, 33)}…"` : `"${value}"`;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}
