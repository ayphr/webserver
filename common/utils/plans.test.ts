import { describe, expect, it } from 'bun:test';
import { PLAN_FEATURES } from '../types/plans';
import { getPlanFeaturesForUser } from './plans';

describe('getPlanFeaturesForUser', () => {
  it('returns free plan features for null/undefined user', () => {
    const features = getPlanFeaturesForUser(null);
    expect(features.maxDevices).toBe(2);
    expect(features.maxLocations).toBe(1);
    expect(features.sharedMaxDataPointsPerUser).toBe(75_000);
    expect(features.dataRetentionDays).toBe(14);
    expect(features.sharedMonthlyCreditsPerUser).toBe(0);
    expect(features.sharedMaxAdditionalCredits).toBe(200);
    expect(features.queryCostCredits).toBe(0);
    expect(features.boostedQueryCostCredits).toBe(0.5);
    expect(features.availableAssistantVariants).toEqual(['lite']);
    expect(features.maxUsers).toBe(1);
    expect(features.smsAlertingPerMonth).toBe(0);
    expect(features.automatedReports).toBe(false);
  });

  it('returns plus plan features for plus tier', () => {
    const features = getPlanFeaturesForUser({
      subscription: {
        tier: 'plus',
        expiresAt: null,
      },
    });
    expect(features.sharedMaxDataPointsPerUser).toBe(500_000);
    expect(features.dataRetentionDays).toBe(365);
    expect(features.maxDevices).toBe(5);
    expect(features.maxLocations).toBe(1);
    expect(features.sharedMonthlyCreditsPerUser).toBe(0);
    expect(features.sharedMaxAdditionalCredits).toBe(200);
    expect(features.queryCostCredits).toBe(0);
    expect(features.boostedQueryCostCredits).toBe(0.5);
    expect(features.availableAssistantVariants).toEqual(['lite']);
    expect(features.maxUsers).toBe(1);
    expect(features.smsAlertingPerMonth).toBe(0);
    expect(features.automatedReports).toBe(false);
  });

  it('does not multiply limits by seats (flat team subscription)', () => {
    const user = {
      subscription: {
        tier: 'pro' as const,
        expiresAt: null,
        seats: 5,
      },
    };

    const features = getPlanFeaturesForUser(user);
    expect(features.sharedMaxDataPointsPerUser).toBe(10_000_000);
    expect(features.dataRetentionDays).toBe(730);
    expect(features.maxDevices).toBe(15);
    expect(features.maxLocations).toBe(3);
    expect(features.sharedMonthlyCreditsPerUser).toBe(250);
    expect(features.sharedMaxAdditionalCredits).toBe(1000);
    expect(features.queryCostCredits).toBe(0);
    expect(features.boostedQueryCostCredits).toBe(0.5);
    expect(features.availableAssistantVariants).toEqual(['lite', 'standard']);
    expect(features.maxUsers).toBe(5);
    expect(features.smsAlertingPerMonth).toBe(50);
    expect(features.automatedReports).toBe(true);
  });

  it('returns business limits, 3y retention, and extra-user addon price', () => {
    const features = getPlanFeaturesForUser('business');
    expect(features.maxUsers).toBe(15);
    expect(features.extraUserAddonPriceAud).toBe(5);
    expect(features.extraUserAddonYearlyPriceAud).toBe(60);
    expect(features.dataRetentionDays).toBe(1095);
    expect(features.maxDevices).toBe(50);
    expect(features.maxLocations).toBe(15);
    expect(features.sharedMaxDataPointsPerUser).toBe(50_000_000);
    expect(features.sharedMonthlyCreditsPerUser).toBe(750);
    expect(features.sharedMaxAdditionalCredits).toBe(5000);
    expect(features.queryCostCredits).toBe(0);
    expect(features.boostedQueryCostCredits).toBe(0.5);
    expect(features.availableAssistantVariants).toEqual(['lite', 'standard', 'ultra']);
    expect(features.smsAlertingPerMonth).toBe(200);
    expect(features.automatedReports).toBe(true);
  });

  it('enables alerts and webhooks only on paid plans', () => {
    expect(PLAN_FEATURES.free.alertsAndWebhooks).toBe(false);
    expect(PLAN_FEATURES.plus.alertsAndWebhooks).toBe(true);
    expect(PLAN_FEATURES.pro.alertsAndWebhooks).toBe(true);
    expect(PLAN_FEATURES.business.alertsAndWebhooks).toBe(true);
  });

  it('normalizes legacy and unknown tiers safely', () => {
    expect(getPlanFeaturesForUser({ subscription: { tier: 'ultra' as never, expiresAt: null } }).maxDevices).toBe(50);
    expect(getPlanFeaturesForUser({ subscription: { tier: 'team-ultra' as never, expiresAt: null } }).alertsAndWebhooks).toBe(true);
    expect(getPlanFeaturesForUser({ subscription: { tier: 'team-plus' as never, expiresAt: null } }).maxDevices).toBe(15);
    expect(getPlanFeaturesForUser({ subscription: { tier: 'lite' as never, expiresAt: null } }).alertsAndWebhooks).toBe(false);
    expect(getPlanFeaturesForUser('unknown' as never).alertsAndWebhooks).toBe(false);
  });
});
