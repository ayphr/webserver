import type { PlanTier } from './plans';
import type { PaidSubscriptionStatus } from './subscription';
import type { UserRole } from './user';

export const DESCENDING_PLAN_TIERS: readonly PlanTier[] = ['business', 'pro', 'plus', 'free'];
export const ASCENDING_PLAN_TIERS: readonly PlanTier[] = ['free', 'plus', 'pro', 'business'];

export type ValueRolloutMode = 'auto_step' | 'tier_schedule' | 'manual';

export type ValueRolloutConfig = {
  mode: ValueRolloutMode;
  /** ISO timestamp when auto_step rollout starts. */
  startedAt?: string;
  /** Hours per tier step when mode === 'auto_step'. */
  stepDurationHours?: number;
  /** Explicit ISO timestamp when each tier becomes active when mode === 'tier_schedule'. */
  tierSchedule?: Partial<Record<PlanTier, string>>;
  /** Number of tiers currently unlocked (1..4) when mode === 'manual'. */
  currentStage?: number;
  /** Stop rolling out before reaching lower-priority tiers (descending) or higher-priority tiers (ascending). */
  stopAtTier?: PlanTier;
  /** Optional percentage (0..100) of teams eligible within the active/unlocked tiers. Defaults to 100. */
  withinTierPercent?: number;
  /** Optional seed override for deterministic within-tier bucketing. */
  hashSeed?: string;
};

export type PercentageRampConfig = {
  startPercent: number;
  startsAt: string;
  endsAt: string;
};

export type RolloutStrategy =
  | { type: 'instant' }
  | { type: 'scheduled'; startsAt: string; endsAt?: string }
  | { type: 'descending_value'; config: ValueRolloutConfig }
  | { type: 'ascending_value'; config: ValueRolloutConfig }
  | { type: 'percentage'; targetPercent: number; hashSeed?: string; ramp?: PercentageRampConfig }
  | { type: 'tier_filter'; tiers: PlanTier[]; mode: 'include' | 'exclude' }
  | { type: 'team_list'; teamIds: string[]; mode: 'include' | 'exclude' }
  | { type: 'user_list'; userUuids: string[]; mode: 'include' | 'exclude' }
  | { type: 'role_filter'; roles: UserRole[] }
  | { type: 'seat_count'; minSeats?: number; maxSeats?: number }
  | { type: 'account_age'; subject: 'team' | 'user'; minDays?: number; maxDays?: number }
  | { type: 'subscription_status'; statuses: Array<'free' | PaidSubscriptionStatus> }
  | { type: 'credit_balance'; minAvailable?: number; maxAvailable?: number }
  | { type: 'composite'; operator: 'AND' | 'OR'; rules: RolloutStrategy[] };

export type RolloutStrategyType = RolloutStrategy['type'];

export type RolloutStrategyMetadata = {
  type: RolloutStrategyType;
  title: string;
  description: string;
  whenToUse: string;
  example: string;
  /** Whether this strategy is safe to use when a policy overrides global (pre-auth) flags. */
  supportsGlobalFlags: boolean;
  /** Whether this strategy supports manual stage stepping. */
  supportsManualAdvance: boolean;
};

export const ROLLOUT_STRATEGY_METADATA: readonly RolloutStrategyMetadata[] = [
  {
    type: 'instant',
    title: 'Instant',
    description: 'Applies immediately to every eligible user and team while the policy is enabled.',
    whenToUse: 'Use for emergency kill switches, global announcements, or fully rolled-out changes.',
    example: 'Turn off queries immediately for everyone during a database issue.',
    supportsGlobalFlags: true,
    supportsManualAdvance: false,
  },
  {
    type: 'scheduled',
    title: 'Scheduled window',
    description: 'Applies only between a start time and optional end time (UTC).',
    whenToUse: 'Use for planned maintenance banners, launches, or time-boxed promos.',
    example: 'Show a maintenance banner from 02:00 UTC to 04:00 UTC on Sunday.',
    supportsGlobalFlags: true,
    supportsManualAdvance: false,
  },
  {
    type: 'descending_value',
    title: 'Descending value (Business → Free)',
    description: 'Rolls out starting with Business teams, then Pro, Plus, and finally Free.',
    whenToUse: 'Use when high-value paying teams should receive a feature or fix first.',
    example: 'Unlock a new Iris feature for Business first, then expand one tier every 24 hours.',
    supportsGlobalFlags: false,
    supportsManualAdvance: true,
  },
  {
    type: 'ascending_value',
    title: 'Ascending value (Free → Business)',
    description: 'Rolls out starting with Free teams, then Plus, Pro, and finally Business.',
    whenToUse: 'Use for low-risk soak testing before exposing changes to high-value accounts.',
    example: 'Test a new query engine on Free and Plus teams before enabling it for Business.',
    supportsGlobalFlags: false,
    supportsManualAdvance: true,
  },
  {
    type: 'percentage',
    title: 'Percentage rollout',
    description: 'Deterministically enables for a percentage of teams using a stable hash, with optional linear time ramp.',
    whenToUse: 'Use for gradual canary releases where the same team always stays in the same bucket.',
    example: 'Ramp from 5% to 100% over 48 hours without flickering users on and off.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
  {
    type: 'tier_filter',
    title: 'Plan tier filter',
    description: 'Matches only teams on selected plan tiers (or excludes selected tiers).',
    whenToUse: 'Use for plan-gated features, beta previews for Pro/Business, or excluding Free.',
    example: 'Include only Pro and Business teams.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
  {
    type: 'team_list',
    title: 'Team allowlist / denylist',
    description: 'Targets an explicit list of team IDs to include or exclude.',
    whenToUse: 'Use for internal dogfooding, VIP beta customers, or isolating a single team.',
    example: 'Enable an experimental flag for two pilot customer teams.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
  {
    type: 'user_list',
    title: 'User allowlist / denylist',
    description: 'Targets an explicit list of individual user UUIDs to include or exclude.',
    whenToUse: 'Use for per-person testing, demos, or granting an individual override.',
    example: 'Show beta UI only to specific testers regardless of which team they switch to.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
  {
    type: 'role_filter',
    title: 'Account role',
    description: 'Targets users with specific roles such as staff or regular users.',
    whenToUse: 'Use to test unreleased features internally with staff accounts before public rollout.',
    example: 'Enable beta features for staff users only.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
  {
    type: 'seat_count',
    title: 'Team seat count',
    description: 'Targets teams whose member/seat count falls within a minimum and maximum range.',
    whenToUse: 'Use to tailor rollouts for solo teams vs. larger organizations.',
    example: 'Roll out a collaboration tool first to teams with 5 or more seats.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
  {
    type: 'account_age',
    title: 'Account age',
    description: 'Targets teams or users based on how many days ago they were created.',
    whenToUse: 'Use for onboarding experiments on new sign-ups or early access for long-time accounts.',
    example: 'Enable a feature only for teams created at least 30 days ago.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
  {
    type: 'subscription_status',
    title: 'Subscription status',
    description: 'Targets teams matching specific billing statuses such as trialing, active, or past_due.',
    whenToUse: 'Use for trial-specific behavior or gentle restrictions on past-due accounts.',
    example: 'Apply a tighter query limit to trialing teams.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
  {
    type: 'credit_balance',
    title: 'Credit balance',
    description: 'Targets teams based on their currently available credit balance.',
    whenToUse: 'Use for low-credit nudges, cost protections, or high-balance previews.',
    example: 'Switch teams with fewer than 10 credits to the fast Iris model tier.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
  {
    type: 'composite',
    title: 'Composite (AND / OR)',
    description: 'Combines multiple rollout strategies with logical AND or OR rules.',
    whenToUse: 'Use for precise targeting like "Pro/Business teams AND 25% rollout".',
    example: 'Match teams in (Pro OR Business) AND account age >= 14 days.',
    supportsGlobalFlags: false,
    supportsManualAdvance: false,
  },
];

const STRATEGY_META_MAP = new Map<RolloutStrategyType, RolloutStrategyMetadata>(
  ROLLOUT_STRATEGY_METADATA.map((item) => [item.type, item]),
);

export function getRolloutStrategyMetadata(type: RolloutStrategyType): RolloutStrategyMetadata {
  return STRATEGY_META_MAP.get(type) ?? ROLLOUT_STRATEGY_METADATA[0]!;
}

export function strategySupportsGlobalFlags(strategy: RolloutStrategy): boolean {
  if (strategy.type === 'instant' || strategy.type === 'scheduled') return true;
  if (strategy.type === 'composite') {
    return strategy.rules.length > 0 && strategy.rules.every(strategySupportsGlobalFlags);
  }
  return false;
}

export function getOrderedTiersForStrategy(
  type: 'descending_value' | 'ascending_value',
  stopAtTier?: PlanTier,
): PlanTier[] {
  const full = type === 'descending_value' ? [...DESCENDING_PLAN_TIERS] : [...ASCENDING_PLAN_TIERS];
  if (!stopAtTier) return full;
  const idx = full.indexOf(stopAtTier);
  return idx === -1 ? full : full.slice(0, idx + 1);
}

export function isRolloutStrategy(value: unknown): value is RolloutStrategy {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  switch (s.type) {
    case 'instant':
      return true;
    case 'scheduled':
      return typeof s.startsAt === 'string' && (s.endsAt === undefined || typeof s.endsAt === 'string');
    case 'descending_value':
    case 'ascending_value': {
      const cfg = s.config as Record<string, unknown> | undefined;
      if (!cfg || typeof cfg !== 'object') return false;
      return cfg.mode === 'auto_step' || cfg.mode === 'tier_schedule' || cfg.mode === 'manual';
    }
    case 'percentage':
      return typeof s.targetPercent === 'number' && Number.isFinite(s.targetPercent);
    case 'tier_filter':
      return Array.isArray(s.tiers) && (s.mode === 'include' || s.mode === 'exclude');
    case 'team_list':
      return Array.isArray(s.teamIds) && (s.mode === 'include' || s.mode === 'exclude');
    case 'user_list':
      return Array.isArray(s.userUuids) && (s.mode === 'include' || s.mode === 'exclude');
    case 'role_filter':
      return Array.isArray(s.roles);
    case 'seat_count':
      return (s.minSeats === undefined || typeof s.minSeats === 'number')
        && (s.maxSeats === undefined || typeof s.maxSeats === 'number');
    case 'account_age':
      return (s.subject === 'team' || s.subject === 'user')
        && (s.minDays === undefined || typeof s.minDays === 'number')
        && (s.maxDays === undefined || typeof s.maxDays === 'number');
    case 'subscription_status':
      return Array.isArray(s.statuses);
    case 'credit_balance':
      return (s.minAvailable === undefined || typeof s.minAvailable === 'number')
        && (s.maxAvailable === undefined || typeof s.maxAvailable === 'number');
    case 'composite':
      return (s.operator === 'AND' || s.operator === 'OR')
        && Array.isArray(s.rules)
        && s.rules.every(isRolloutStrategy);
    default:
      return false;
  }
}
