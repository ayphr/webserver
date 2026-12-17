import type { AssistantVariant } from './assistant';
import type { SubscriptionTier } from './subscription';

export type UserAccessCount = number | 'team';

export type EventsAccess = 'limited' | 'standard' | 'priority';

export type PlanTier = 'free' | SubscriptionTier;

export const PLAN_NAMES: Record<PlanTier, string> = {
  free: 'Free',
  plus: 'Plus',
  ultra: 'Ultra',
};

export type PlanFeatures = {
  sharedMaxDataPointsPerUser: number;
  dataRetentionDays: number;
  maxDevices: number;
  maxLocations: number;
  maxAdditionalUsersAccess: UserAccessCount;
  sharedMonthlyCreditsPerUser: number;
  sharedMaxAdditionalCredits: number;
  sharedQueryBoostLimitMonthlyPerUser: number;
  queryComputeUnitLimit: number;
  queryCostCredits: number;
  boostedQueryCostCredits: number;
  availableAssistantVariants: AssistantVariant[];
  dataShared: boolean;
  eventsAccess: EventsAccess;
  maxUsers: number;
  forecasts: boolean;
  alertsAndWebhooks: boolean;
  dataFillMaxPoints: number;
  dataFillCreditCostPerThousandPoints: number;
};

export const PLAN_FEATURES: Record<PlanTier, PlanFeatures> = {
  free: {
    sharedMaxDataPointsPerUser: 500_000,
    dataRetentionDays: 14,
    maxDevices: 2,
    maxLocations: 1,
    maxAdditionalUsersAccess: 0,
    sharedMonthlyCreditsPerUser: 0,
    sharedMaxAdditionalCredits: 200,
    sharedQueryBoostLimitMonthlyPerUser: 0,
    queryComputeUnitLimit: 15,
    queryCostCredits: 0.5,
    boostedQueryCostCredits: 4,
    availableAssistantVariants: ['lite', 'standard'],
    dataShared: true,
    eventsAccess: 'limited',
    maxUsers: 1,
    forecasts: false,
    alertsAndWebhooks: false,
    dataFillMaxPoints: 1000,
    dataFillCreditCostPerThousandPoints: 1,
  },
  plus: {
    sharedMaxDataPointsPerUser: 20_000_000,
    dataRetentionDays: 365,
    maxDevices: 25,
    maxLocations: 2,
    maxAdditionalUsersAccess: 'team',
    sharedMonthlyCreditsPerUser: 750,
    sharedMaxAdditionalCredits: 1000,
    sharedQueryBoostLimitMonthlyPerUser: 100,
    queryComputeUnitLimit: 500,
    queryCostCredits: 0.2,
    boostedQueryCostCredits: 3,
    availableAssistantVariants: ['lite', 'standard', 'ultra'],
    dataShared: true,
    eventsAccess: 'standard',
    maxUsers: 5,
    forecasts: true,
    alertsAndWebhooks: true,
    dataFillMaxPoints: 500_000,
    dataFillCreditCostPerThousandPoints: 0.5,
  },
  ultra: {
    sharedMaxDataPointsPerUser: 150_000_000,
    dataRetentionDays: 1095,
    maxDevices: 50,
    maxLocations: 5,
    maxAdditionalUsersAccess: 'team',
    sharedMonthlyCreditsPerUser: 5000,
    sharedMaxAdditionalCredits: 7500,
    sharedQueryBoostLimitMonthlyPerUser: 1000,
    queryComputeUnitLimit: 1000,
    queryCostCredits: 0.15,
    boostedQueryCostCredits: 2,
    availableAssistantVariants: ['lite', 'standard', 'ultra'],
    dataShared: false,
    eventsAccess: 'standard',
    maxUsers: Number.POSITIVE_INFINITY,
    forecasts: true,
    alertsAndWebhooks: true,
    dataFillMaxPoints: 5_000_000,
    dataFillCreditCostPerThousandPoints: 0.35,
  },
};
