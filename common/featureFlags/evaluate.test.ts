import { describe, expect, test } from 'bun:test';
import {
  BASE_POLICY_ID,
  evaluateFeatureFlags,
  getSeedFlagValues,
  getStrategyProgress,
  hashBucket,
  matchesStrategy,
  validateFeatureFlagChanges,
  validatePolicyStrategyForChanges,
  type BaseFeatureFlagPolicy,
  type FeatureFlagPolicy,
  type RolloutStrategy,
} from '../index';

function makePolicy(overrides: Partial<FeatureFlagPolicy> & Pick<FeatureFlagPolicy, 'id' | 'position' | 'changes' | 'strategy'>): FeatureFlagPolicy {
  const nowIso = '2026-12-30T00:00:00.000Z';
  return {
    isBase: false,
    name: overrides.id,
    enabled: true,
    archived: false,
    version: 1,
    createdAt: nowIso,
    createdByUuid: 'staff-1',
    createdByUsername: 'staff',
    updatedAt: nowIso,
    updatedByUuid: 'staff-1',
    updatedByUsername: 'staff',
    ...overrides,
  };
}

function makeBase(values: Partial<BaseFeatureFlagPolicy['values']> = {}): BaseFeatureFlagPolicy {
  return {
    id: BASE_POLICY_ID,
    isBase: true,
    values: { ...getSeedFlagValues(), ...values },
    version: 1,
  };
}

describe('feature flag evaluator', () => {
  test('returns Base Policy defaults when no overlays exist', () => {
    const result = evaluateFeatureFlags({
      basePolicy: makeBase({ 'iris.enabled': false, 'queries.maxRows': 1200 }),
      policies: [],
      overrideLayerId: null,
      context: { scope: 'full', team: { id: 'team-1', planTier: 'free' } },
    });
    expect(result.flags['iris.enabled']).toBe(false);
    expect(result.flags['queries.maxRows']).toBe(1200);
    expect(result.sources['iris.enabled']).toBe(BASE_POLICY_ID);
    expect(result.overrideActive).toBeNull();
  });

  test('applies strict ascending position precedence and skips disabled/archived policies', () => {
    const low = makePolicy({
      id: 'low',
      position: 100,
      changes: { 'iris.maxVariant': 'lite', 'queries.maxRows': 500 },
      strategy: { type: 'instant' },
    });
    const high = makePolicy({
      id: 'high',
      position: 200,
      changes: { 'iris.maxVariant': 'standard' },
      strategy: { type: 'user_list', userUuids: ['u-1'], mode: 'include' },
    });
    const disabled = makePolicy({
      id: 'disabled',
      position: 300,
      enabled: false,
      changes: { 'iris.enabled': false },
      strategy: { type: 'instant' },
    });
    const archived = makePolicy({
      id: 'archived',
      position: 400,
      archived: true,
      changes: { 'queries.enabled': false },
      strategy: { type: 'instant' },
    });

    const result = evaluateFeatureFlags({
      basePolicy: makeBase(),
      policies: [high, archived, disabled, low],
      overrideLayerId: null,
      context: {
        scope: 'full',
        user: { uuid: 'u-1', role: 'user' },
        team: { id: 't-1', planTier: 'pro' },
      },
    });

    expect(result.flags['iris.maxVariant']).toBe('standard');
    expect(result.sources['iris.maxVariant']).toBe('high');
    expect(result.flags['queries.maxRows']).toBe(500);
    expect(result.sources['queries.maxRows']).toBe('low');
    expect(result.flags['iris.enabled']).toBe(true);
    expect(result.flags['queries.enabled']).toBe(true);
    expect(result.matchedPolicyIds).toEqual(['low', 'high']);
  });

  test('override on Base Policy ignores all overlay policies', () => {
    const p1 = makePolicy({
      id: 'p1',
      position: 100,
      changes: { 'iris.enabled': false },
      strategy: { type: 'instant' },
    });
    const result = evaluateFeatureFlags({
      basePolicy: makeBase({ 'iris.enabled': true }),
      policies: [p1],
      overrideLayerId: BASE_POLICY_ID,
      context: { scope: 'full', team: { id: 't-1', planTier: 'business' } },
    });
    expect(result.flags['iris.enabled']).toBe(true);
    expect(result.sources['iris.enabled']).toBe(BASE_POLICY_ID);
    expect(result.overrideActive).toBe(BASE_POLICY_ID);
    expect(result.matchedPolicyIds).toEqual([]);
  });

  test('override on overlay policy bypasses other overlays and its own strategy, falling back to base for unset flags', () => {
    const p1 = makePolicy({
      id: 'p1',
      position: 100,
      changes: { 'queries.enabled': false },
      strategy: { type: 'instant' },
    });
    const target = makePolicy({
      id: 'target',
      position: 50,
      enabled: false,
      changes: { 'iris.enabled': false },
      strategy: { type: 'tier_filter', tiers: ['business'], mode: 'include' },
    });
    const result = evaluateFeatureFlags({
      basePolicy: makeBase({ 'queries.enabled': true, 'queries.maxRows': 3000 }),
      policies: [p1, target],
      overrideLayerId: 'target',
      context: { scope: 'full', team: { id: 'free-team', planTier: 'free' } },
    });
    expect(result.flags['iris.enabled']).toBe(false);
    expect(result.sources['iris.enabled']).toBe('target');
    expect(result.flags['queries.enabled']).toBe(true);
    expect(result.sources['queries.enabled']).toBe(BASE_POLICY_ID);
    expect(result.flags['queries.maxRows']).toBe(3000);
    expect(result.overrideActive).toBe('target');
  });

  test('descending_value auto_step progresses Business -> Pro -> Plus -> Free', () => {
    const strategy: RolloutStrategy = {
      type: 'descending_value',
      config: {
        mode: 'auto_step',
        startedAt: '2026-12-01T00:00:00.000Z',
        stepDurationHours: 24,
      },
    };
    const day0 = new Date('2026-12-01T01:00:00.000Z');
    const day1 = new Date('2026-12-02T01:00:00.000Z');
    const day3 = new Date('2026-12-04T01:00:00.000Z');

    expect(matchesStrategy(strategy, 'p1', { scope: 'full', team: { id: 'b', planTier: 'business' } }, day0)).toBe(true);
    expect(matchesStrategy(strategy, 'p1', { scope: 'full', team: { id: 'p', planTier: 'pro' } }, day0)).toBe(false);
    expect(matchesStrategy(strategy, 'p1', { scope: 'full', team: { id: 'p', planTier: 'pro' } }, day1)).toBe(true);
    expect(matchesStrategy(strategy, 'p1', { scope: 'full', team: { id: 'f', planTier: 'free' } }, day3)).toBe(true);
    expect(getStrategyProgress(strategy, day1).unlockedTiers).toEqual(['business', 'pro']);
  });

  test('ascending_value manual stage unlocks Free -> Plus -> Pro -> Business', () => {
    const strategy: RolloutStrategy = {
      type: 'ascending_value',
      config: { mode: 'manual', currentStage: 2, stopAtTier: 'pro' },
    };
    expect(matchesStrategy(strategy, 'p1', { scope: 'full', team: { id: 'f', planTier: 'free' } })).toBe(true);
    expect(matchesStrategy(strategy, 'p1', { scope: 'full', team: { id: 'pl', planTier: 'plus' } })).toBe(true);
    expect(matchesStrategy(strategy, 'p1', { scope: 'full', team: { id: 'pr', planTier: 'pro' } })).toBe(false);
    expect(getStrategyProgress(strategy).totalStages).toBe(3);
  });

  test('tier_schedule unlocks tiers at explicit timestamps', () => {
    const strategy: RolloutStrategy = {
      type: 'descending_value',
      config: {
        mode: 'tier_schedule',
        tierSchedule: {
          business: '2026-12-01T00:00:00.000Z',
          pro: '2026-12-05T00:00:00.000Z',
        },
      },
    };
    const mid = new Date('2026-12-02T00:00:00.000Z');
    expect(matchesStrategy(strategy, 'p1', { scope: 'full', team: { id: 'b', planTier: 'business' } }, mid)).toBe(true);
    expect(matchesStrategy(strategy, 'p1', { scope: 'full', team: { id: 'p', planTier: 'pro' } }, mid)).toBe(false);
  });

  test('percentage bucketing is deterministic and supports linear ramp', () => {
    const b1 = hashBucket('seed-a', 'team-42');
    const b2 = hashBucket('seed-a', 'team-42');
    expect(b1).toBe(b2);
    expect(b1).toBeGreaterThanOrEqual(0);
    expect(b1).toBeLessThan(100);

    const strategy: RolloutStrategy = {
      type: 'percentage',
      targetPercent: 100,
      ramp: {
        startPercent: 0,
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-03T00:00:00.000Z',
      },
    };
    expect(getStrategyProgress(strategy, new Date('2026-12-02T00:00:00.000Z')).percent).toBe(50);
  });

  test('supports scheduled, team_list, user_list, role_filter, seat_count, account_age, subscription_status, credit_balance, and composite', () => {
    const now = new Date('2026-12-10T00:00:00.000Z');
    const ctx = {
      scope: 'full' as const,
      user: { uuid: 'u-9', role: 'staff' as const, createdAt: '2026-11-01T00:00:00.000Z' },
      team: {
        id: 't-9',
        planTier: 'pro' as const,
        seatCount: 8,
        createdAt: '2026-10-01T00:00:00.000Z',
        subscriptionStatus: 'active' as const,
        availableCredits: 120,
      },
      now,
    };

    expect(matchesStrategy({ type: 'scheduled', startsAt: '2026-12-09T00:00:00Z', endsAt: '2026-12-11T00:00:00Z' }, 's', ctx, now)).toBe(true);
    expect(matchesStrategy({ type: 'scheduled', startsAt: '2026-12-11T00:00:00Z' }, 's', ctx, now)).toBe(false);
    expect(matchesStrategy({ type: 'team_list', teamIds: ['t-9'], mode: 'include' }, 's', ctx, now)).toBe(true);
    expect(matchesStrategy({ type: 'team_list', teamIds: ['t-9'], mode: 'exclude' }, 's', ctx, now)).toBe(false);
    expect(matchesStrategy({ type: 'user_list', userUuids: ['u-9'], mode: 'include' }, 's', ctx, now)).toBe(true);
    expect(matchesStrategy({ type: 'role_filter', roles: ['staff'] }, 's', ctx, now)).toBe(true);
    expect(matchesStrategy({ type: 'seat_count', minSeats: 5, maxSeats: 10 }, 's', ctx, now)).toBe(true);
    expect(matchesStrategy({ type: 'seat_count', minSeats: 10 }, 's', ctx, now)).toBe(false);
    expect(matchesStrategy({ type: 'account_age', subject: 'team', minDays: 30 }, 's', ctx, now)).toBe(true);
    expect(matchesStrategy({ type: 'subscription_status', statuses: ['active', 'trialing'] }, 's', ctx, now)).toBe(true);
    expect(matchesStrategy({ type: 'credit_balance', minAvailable: 100, maxAvailable: 200 }, 's', ctx, now)).toBe(true);
    expect(matchesStrategy({
      type: 'composite',
      operator: 'AND',
      rules: [
        { type: 'tier_filter', tiers: ['pro'], mode: 'include' },
        { type: 'seat_count', minSeats: 5 },
      ],
    }, 's', ctx, now)).toBe(true);
  });

  test('validates flag changes and rejects non-global strategies on global flags', () => {
    expect(validateFeatureFlagChanges({ 'queries.maxRows': 2500, 'iris.maxVariant': 'lite' }).valid).toBe(true);
    expect(validateFeatureFlagChanges({ 'queries.maxRows': 1 }).valid).toBe(false);
    expect(validateFeatureFlagChanges({ 'iris.maxVariant': 'mega' }).valid).toBe(false);
    expect(validateFeatureFlagChanges({ 'unknown.flag': true }).valid).toBe(false);

    expect(
      validatePolicyStrategyForChanges({ type: 'tier_filter', tiers: ['pro'], mode: 'include' }, { 'auth.signUpsEnabled': false }).valid,
    ).toBe(false);
    expect(
      validatePolicyStrategyForChanges({ type: 'scheduled', startsAt: '2026-12-01T00:00:00Z' }, { 'auth.signUpsEnabled': false }).valid,
    ).toBe(true);
  });

  test('global scope evaluation ignores team and user flag overrides', () => {
    const p = makePolicy({
      id: 'mixed',
      position: 100,
      changes: { 'service.suspended': true, 'iris.enabled': false },
      strategy: { type: 'instant' },
    });
    const result = evaluateFeatureFlags({
      basePolicy: makeBase(),
      policies: [p],
      overrideLayerId: null,
      context: { scope: 'global' },
    });
    expect(result.flags['service.suspended']).toBe(true);
    expect(result.flags['iris.enabled']).toBe(true);
    expect(result.sources['iris.enabled']).toBe(BASE_POLICY_ID);
  });
});
