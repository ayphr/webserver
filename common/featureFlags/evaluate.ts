import {
  FEATURE_FLAG_DEFINITIONS,
  FEATURE_FLAG_REGISTRY,
  getSeedFlagValues,
  isFeatureFlagKey,
  type FeatureFlagKey,
  type FeatureFlagValue,
  type FeatureFlagValueMap,
  type PartialFeatureFlagValues,
} from '../types/featureFlags';
import {
  getOrderedTiersForStrategy,
  strategySupportsGlobalFlags,
  type RolloutStrategy,
  type ValueRolloutConfig,
} from '../types/featureFlagStrategies';
import {
  BASE_POLICY_ID,
  type BaseFeatureFlagPolicy,
  type FeatureFlagPolicy,
} from '../types/featureFlagApi';
import type { PlanTier } from '../types/plans';
import type { PaidSubscriptionStatus } from '../types/subscription';
import type { UserRole } from '../types/user';

export type FeatureFlagEvaluationContext = {
  scope: 'global' | 'full';
  user?: {
    uuid: string;
    role: UserRole;
    createdAt?: Date | string;
  };
  team?: {
    id: string;
    planTier: PlanTier;
    seatCount?: number;
    createdAt?: Date | string;
    subscriptionStatus?: 'free' | PaidSubscriptionStatus;
    availableCredits?: number;
  };
  now?: Date;
};

export type FeatureFlagEvaluationResult = {
  flags: FeatureFlagValueMap;
  sources: Record<FeatureFlagKey, string>;
  matchedPolicyIds: string[];
  overrideActive: string | null;
};

export type StrategyProgress = {
  label: string;
  percent: number;
  unlockedTiers?: PlanTier[];
  currentStage?: number;
  totalStages?: number;
};

/**
 * Pure, browser-safe deterministic bucket hash mapped to [0, 100).
 * Uses 32-bit FNV-1a with final avalanche mixing so teams/users stay in stable buckets.
 */
export function hashBucket(seed: string, identifier: string): number {
  const input = `${seed}:${identifier}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  const unsigned = hash >>> 0;
  return (unsigned / 0x100000000) * 100;
}

function toTimestampMs(value?: Date | string): number | null {
  if (!value) return null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function getAgeDays(createdAt: Date | string | undefined, nowMs: number): number | null {
  const createdMs = toTimestampMs(createdAt);
  if (createdMs === null) return null;
  return Math.max(0, (nowMs - createdMs) / (24 * 60 * 60 * 1000));
}

function matchesValueRollout(
  type: 'descending_value' | 'ascending_value',
  config: ValueRolloutConfig,
  policyId: string,
  context: FeatureFlagEvaluationContext,
  nowMs: number,
): boolean {
  const team = context.team;
  if (!team) return false;

  const orderedTiers = getOrderedTiersForStrategy(type, config.stopAtTier);
  const tierIndex = orderedTiers.indexOf(team.planTier);
  if (tierIndex === -1) return false;

  let unlocked = false;
  if (config.mode === 'manual') {
    const stage = Math.max(0, Math.min(orderedTiers.length, Math.floor(config.currentStage ?? 0)));
    unlocked = tierIndex < stage;
  } else if (config.mode === 'tier_schedule') {
    const scheduledMs = toTimestampMs(config.tierSchedule?.[team.planTier]);
    unlocked = scheduledMs !== null && nowMs >= scheduledMs;
  } else {
    // auto_step
    const startMs = toTimestampMs(config.startedAt);
    const stepHours = Math.max(0, config.stepDurationHours ?? 24);
    if (startMs === null || nowMs < startMs) {
      unlocked = false;
    } else if (stepHours === 0) {
      unlocked = true;
    } else {
      const elapsedHours = (nowMs - startMs) / (60 * 60 * 1000);
      const stagesUnlocked = Math.floor(elapsedHours / stepHours) + 1;
      unlocked = tierIndex < stagesUnlocked;
    }
  }

  if (!unlocked) return false;

  const withinPercent = config.withinTierPercent ?? 100;
  if (withinPercent >= 100) return true;
  if (withinPercent <= 0) return false;

  const bucket = hashBucket(config.hashSeed ?? policyId, team.id);
  return bucket < withinPercent;
}

export function getEffectivePercentage(
  strategy: Extract<RolloutStrategy, { type: 'percentage' }>,
  nowMs: number,
): number {
  const target = Math.max(0, Math.min(100, strategy.targetPercent));
  if (!strategy.ramp) return target;

  const startMs = toTimestampMs(strategy.ramp.startsAt);
  const endMs = toTimestampMs(strategy.ramp.endsAt);
  const startPercent = Math.max(0, Math.min(100, strategy.ramp.startPercent));
  if (startMs === null || endMs === null || endMs <= startMs) {
    return nowMs >= (startMs ?? 0) ? target : startPercent;
  }
  if (nowMs <= startMs) return startPercent;
  if (nowMs >= endMs) return target;

  const ratio = (nowMs - startMs) / (endMs - startMs);
  return startPercent + (target - startPercent) * ratio;
}

export function matchesStrategy(
  strategy: RolloutStrategy,
  policyId: string,
  context: FeatureFlagEvaluationContext,
  now: Date = context.now ?? new Date(),
): boolean {
  const nowMs = now.getTime();

  switch (strategy.type) {
    case 'instant':
      return true;
    case 'scheduled': {
      const startMs = toTimestampMs(strategy.startsAt);
      const endMs = toTimestampMs(strategy.endsAt);
      if (startMs === null || nowMs < startMs) return false;
      if (endMs !== null && nowMs > endMs) return false;
      return true;
    }
    case 'descending_value':
      return matchesValueRollout('descending_value', strategy.config, policyId, context, nowMs);
    case 'ascending_value':
      return matchesValueRollout('ascending_value', strategy.config, policyId, context, nowMs);
    case 'percentage': {
      const identifier = context.team?.id ?? context.user?.uuid;
      if (!identifier) return false;
      const effectivePercent = getEffectivePercentage(strategy, nowMs);
      if (effectivePercent >= 100) return true;
      if (effectivePercent <= 0) return false;
      return hashBucket(strategy.hashSeed ?? policyId, identifier) < effectivePercent;
    }
    case 'tier_filter': {
      if (!context.team) return false;
      const included = strategy.tiers.includes(context.team.planTier);
      return strategy.mode === 'include' ? included : !included;
    }
    case 'team_list': {
      if (!context.team) return false;
      const included = strategy.teamIds.includes(context.team.id);
      return strategy.mode === 'include' ? included : !included;
    }
    case 'user_list': {
      if (!context.user) return false;
      const included = strategy.userUuids.includes(context.user.uuid);
      return strategy.mode === 'include' ? included : !included;
    }
    case 'role_filter': {
      if (!context.user) return false;
      return strategy.roles.includes(context.user.role);
    }
    case 'seat_count': {
      const seats = context.team?.seatCount;
      if (seats === undefined || !Number.isFinite(seats)) return false;
      if (strategy.minSeats !== undefined && seats < strategy.minSeats) return false;
      if (strategy.maxSeats !== undefined && seats > strategy.maxSeats) return false;
      return true;
    }
    case 'account_age': {
      const createdAt = strategy.subject === 'team' ? context.team?.createdAt : context.user?.createdAt;
      const ageDays = getAgeDays(createdAt, nowMs);
      if (ageDays === null) return false;
      if (strategy.minDays !== undefined && ageDays < strategy.minDays) return false;
      if (strategy.maxDays !== undefined && ageDays > strategy.maxDays) return false;
      return true;
    }
    case 'subscription_status': {
      const status = context.team?.subscriptionStatus;
      if (!status) return false;
      return strategy.statuses.includes(status);
    }
    case 'credit_balance': {
      const available = context.team?.availableCredits;
      if (available === undefined || !Number.isFinite(available)) return false;
      if (strategy.minAvailable !== undefined && available < strategy.minAvailable) return false;
      if (strategy.maxAvailable !== undefined && available > strategy.maxAvailable) return false;
      return true;
    }
    case 'composite': {
      if (strategy.rules.length === 0) return false;
      if (strategy.operator === 'AND') {
        return strategy.rules.every((rule) => matchesStrategy(rule, policyId, context, now));
      }
      return strategy.rules.some((rule) => matchesStrategy(rule, policyId, context, now));
    }
  }
}

export function validatePolicyStrategyForChanges(
  strategy: RolloutStrategy,
  changes: PartialFeatureFlagValues,
): { valid: true } | { valid: false; error: string } {
  const overridesGlobalFlag = Object.keys(changes).some((key) => {
    if (!isFeatureFlagKey(key)) return false;
    return FEATURE_FLAG_REGISTRY[key].scope === 'global';
  });
  if (overridesGlobalFlag && !strategySupportsGlobalFlags(strategy)) {
    return {
      valid: false,
      error: 'Policies that override global flags can only use Instant or Scheduled rollout strategies.',
    };
  }
  return { valid: true };
}

export function mergeBaseValues(storedValues?: Partial<Record<string, FeatureFlagValue>> | null): FeatureFlagValueMap {
  const seeds = getSeedFlagValues() as Record<string, FeatureFlagValue>;
  if (storedValues) {
    for (const def of FEATURE_FLAG_DEFINITIONS) {
      if (Object.prototype.hasOwnProperty.call(storedValues, def.key) && storedValues[def.key] !== undefined) {
        seeds[def.key] = storedValues[def.key] as FeatureFlagValue;
      }
    }
  }
  return seeds as FeatureFlagValueMap;
}

export function evaluateFeatureFlags(params: {
  basePolicy: Pick<BaseFeatureFlagPolicy, 'values'> | null;
  policies: readonly FeatureFlagPolicy[];
  overrideLayerId: string | null;
  context: FeatureFlagEvaluationContext;
  now?: Date;
}): FeatureFlagEvaluationResult {
  const now = params.now ?? params.context.now ?? new Date();
  const resolved = { ...mergeBaseValues(params.basePolicy?.values) } as Record<string, FeatureFlagValue>;
  const sources = {} as Record<FeatureFlagKey, string>;
  for (const def of FEATURE_FLAG_DEFINITIONS) {
    sources[def.key] = BASE_POLICY_ID;
  }

  const applyChanges = (policyId: string, changes: PartialFeatureFlagValues) => {
    for (const [key, value] of Object.entries(changes)) {
      if (!isFeatureFlagKey(key) || value === undefined) continue;
      if (params.context.scope === 'global' && FEATURE_FLAG_REGISTRY[key].scope !== 'global') {
        continue;
      }
      resolved[key] = value as FeatureFlagValue;
      sources[key] = policyId;
    }
  };

  // Override mode: Base Policy rules over all layers unconditionally.
  if (params.overrideLayerId === BASE_POLICY_ID) {
    return {
      flags: resolved as FeatureFlagValueMap,
      sources,
      matchedPolicyIds: [],
      overrideActive: BASE_POLICY_ID,
    };
  }

  // Override mode: single overlay policy applies instantly, bypassing all other overlays and its own strategy.
  if (params.overrideLayerId) {
    const overridePolicy = params.policies.find((p) => p.id === params.overrideLayerId);
    if (overridePolicy) {
      applyChanges(overridePolicy.id, overridePolicy.changes);
      return {
        flags: resolved as FeatureFlagValueMap,
        sources,
        matchedPolicyIds: [overridePolicy.id],
        overrideActive: overridePolicy.id,
      };
    }
  }

  // Normal layered evaluation: strict ascending position order (higher layer wins).
  const activePolicies = params.policies
    .filter((p) => p.enabled && !p.archived)
    .slice()
    .sort((a, b) => a.position - b.position);

  const matchedPolicyIds: string[] = [];
  for (const policy of activePolicies) {
    if (!matchesStrategy(policy.strategy, policy.id, params.context, now)) continue;
    matchedPolicyIds.push(policy.id);
    applyChanges(policy.id, policy.changes);
  }

  return {
    flags: resolved as FeatureFlagValueMap,
    sources,
    matchedPolicyIds,
    overrideActive: null,
  };
}

export function getStrategyProgress(strategy: RolloutStrategy, now: Date = new Date()): StrategyProgress {
  const nowMs = now.getTime();
  switch (strategy.type) {
    case 'instant':
      return { label: 'All eligible', percent: 100 };
    case 'scheduled': {
      const startMs = toTimestampMs(strategy.startsAt);
      const endMs = toTimestampMs(strategy.endsAt);
      if (startMs === null || nowMs < startMs) return { label: 'Scheduled (pending)', percent: 0 };
      if (endMs !== null && nowMs > endMs) return { label: 'Ended', percent: 0 };
      return { label: 'Active window', percent: 100 };
    }
    case 'descending_value':
    case 'ascending_value': {
      const ordered = getOrderedTiersForStrategy(strategy.type, strategy.config.stopAtTier);
      let unlockedCount = 0;
      if (strategy.config.mode === 'manual') {
        unlockedCount = Math.max(0, Math.min(ordered.length, Math.floor(strategy.config.currentStage ?? 0)));
      } else if (strategy.config.mode === 'tier_schedule') {
        unlockedCount = ordered.filter((tier) => {
          const ms = toTimestampMs(strategy.config.tierSchedule?.[tier]);
          return ms !== null && nowMs >= ms;
        }).length;
      } else {
        const startMs = toTimestampMs(strategy.config.startedAt);
        const stepHours = Math.max(0, strategy.config.stepDurationHours ?? 24);
        if (startMs !== null && nowMs >= startMs) {
          unlockedCount = stepHours === 0
            ? ordered.length
            : Math.min(ordered.length, Math.floor((nowMs - startMs) / (stepHours * 60 * 60 * 1000)) + 1);
        }
      }
      const unlockedTiers = ordered.slice(0, unlockedCount);
      const withinPercent = strategy.config.withinTierPercent ?? 100;
      const percent = ordered.length > 0
        ? Math.round((unlockedCount / ordered.length) * Math.min(100, Math.max(0, withinPercent)))
        : 0;
      return {
        label: unlockedCount === 0
          ? 'Waiting'
          : `${unlockedCount}/${ordered.length} tiers${withinPercent < 100 ? ` (${withinPercent}% each)` : ''}`,
        percent,
        unlockedTiers,
        currentStage: unlockedCount,
        totalStages: ordered.length,
      };
    }
    case 'percentage': {
      const pct = Math.round(getEffectivePercentage(strategy, nowMs));
      return { label: `${pct}%`, percent: pct };
    }
    case 'tier_filter':
      return {
        label: `${strategy.mode === 'include' ? 'Only' : 'Except'} ${strategy.tiers.join(', ') || 'none'}`,
        percent: strategy.mode === 'include' ? Math.round((strategy.tiers.length / 4) * 100) : 100,
      };
    case 'team_list':
      return {
        label: `${strategy.mode === 'include' ? 'Include' : 'Exclude'} ${strategy.teamIds.length} team${strategy.teamIds.length === 1 ? '' : 's'}`,
        percent: 0,
      };
    case 'user_list':
      return {
        label: `${strategy.mode === 'include' ? 'Include' : 'Exclude'} ${strategy.userUuids.length} user${strategy.userUuids.length === 1 ? '' : 's'}`,
        percent: 0,
      };
    case 'role_filter':
      return { label: `Roles: ${strategy.roles.join(', ') || 'none'}`, percent: 0 };
    case 'seat_count':
      return { label: `Seats ${strategy.minSeats ?? 0}–${strategy.maxSeats ?? '∞'}`, percent: 0 };
    case 'account_age':
      return { label: `${strategy.subject} age ${strategy.minDays ?? 0}–${strategy.maxDays ?? '∞'}d`, percent: 0 };
    case 'subscription_status':
      return { label: `Status: ${strategy.statuses.join(', ') || 'none'}`, percent: 0 };
    case 'credit_balance':
      return { label: `Credits ${strategy.minAvailable ?? 0}–${strategy.maxAvailable ?? '∞'}`, percent: 0 };
    case 'composite':
      return { label: `${strategy.operator} (${strategy.rules.length} rules)`, percent: 0 };
  }
}
