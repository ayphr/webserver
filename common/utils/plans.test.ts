import { describe, expect, it } from 'bun:test';
import { PLAN_FEATURES } from '../types/plans';
import { getPlanFeaturesForUser } from './plans';

describe('getPlanFeaturesForUser', () => {
  it('returns free plan features for null/undefined user', () => {
    const features = getPlanFeaturesForUser(null);
    expect(features.maxDevices).toBe(2);
    expect(features.sharedMaxDataPointsPerUser).toBe(500_000);
    expect(features.dataRetentionDays).toBe(14);
    expect(features.queryComputeUnitLimit).toBe(15);
    expect(features.availableAssistantVariants).toEqual(['lite', 'standard']);
  });

  it('does not multiply limits by seats (flat team subscription)', () => {
    const user = {
      subscription: {
        tier: 'plus' as const,
        expiresAt: null,
        seats: 5,
      },
    };

    const features = getPlanFeaturesForUser(user);
    expect(features.sharedMaxDataPointsPerUser).toBe(20_000_000);
    expect(features.sharedMonthlyCreditsPerUser).toBe(750);
    expect(features.sharedQueryBoostLimitMonthlyPerUser).toBe(100);
    expect(features.maxUsers).toBe(5);
  });

  it('returns unlimited users and 3y retention for ultra', () => {
    const features = getPlanFeaturesForUser('ultra');
    expect(features.maxUsers).toBe(Number.POSITIVE_INFINITY);
    expect(features.dataRetentionDays).toBe(1095);
    expect(features.sharedMaxDataPointsPerUser).toBe(150_000_000);
    expect(features.sharedMonthlyCreditsPerUser).toBe(5000);
  });

  it('enables alerts and webhooks only on paid plans', () => {
    expect(PLAN_FEATURES.free.alertsAndWebhooks).toBe(false);
    expect(PLAN_FEATURES.plus.alertsAndWebhooks).toBe(true);
    expect(PLAN_FEATURES.ultra.alertsAndWebhooks).toBe(true);
  });

  it('normalizes legacy and unknown tiers safely', () => {
    expect(getPlanFeaturesForUser({ subscription: { tier: 'team-ultra' as never, expiresAt: null } }).alertsAndWebhooks).toBe(true);
    expect(getPlanFeaturesForUser({ subscription: { tier: 'team-plus' as never, expiresAt: null } }).alertsAndWebhooks).toBe(true);
    expect(getPlanFeaturesForUser({ subscription: { tier: 'lite' as never, expiresAt: null } }).alertsAndWebhooks).toBe(false);
    expect(getPlanFeaturesForUser('unknown' as never).alertsAndWebhooks).toBe(false);
  });
});
