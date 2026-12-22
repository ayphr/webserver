import type { AssistantVariant } from './assistant';
import type { SubscriptionTier } from './subscription';

export type UserAccessCount = number | 'team';

export type EventsAccess = 'limited' | 'standard' | 'priority';

export type PlanTier = 'free' | SubscriptionTier;

export const PLAN_NAMES: Record<PlanTier, string> = {
  free: 'Free',
  plus: 'Plus',
  pro: 'Pro',
  ultra: 'Ultra',
};

export const ULTRA_INCLUDED_USERS = 15;
export const ULTRA_EXTRA_USER_PRICE_AUD = 5;
export const ULTRA_EXTRA_USER_YEARLY_PRICE_AUD = 60;

export type PlanFeatures = {
  sharedMaxDataPointsPerUser: number;
  dataRetentionDays: number;
  maxDevices: number;
  maxLocations: number;
  maxAdditionalUsersAccess: UserAccessCount;
  sharedMonthlyCreditsPerUser: number;
  sharedMaxAdditionalCredits: number;
  queryCostCredits: number;
  boostedQueryCostCredits: number;
  availableAssistantVariants: AssistantVariant[];
  dataShared: boolean;
  eventsAccess: EventsAccess;
  maxUsers: number;
  /** Monthly per-user addon price (AUD) for users above maxUsers. */
  extraUserAddonPriceAud?: number;
  /** Yearly per-user addon price (AUD) for users above maxUsers when billed yearly. */
  extraUserAddonYearlyPriceAud?: number;
  forecasts: boolean;
  alertsAndWebhooks: boolean;
  dataFillMaxPoints: number;
  dataFillCreditCostPerThousandPoints: number;
};

export const PLAN_FEATURES: Record<PlanTier, PlanFeatures> = {
  free: {
    sharedMaxDataPointsPerUser: 75_000,
    dataRetentionDays: 14,
    maxDevices: 2,
    maxLocations: 1,
    maxAdditionalUsersAccess: 0,
    sharedMonthlyCreditsPerUser: 0,
    sharedMaxAdditionalCredits: 200,
    queryCostCredits: 0,
    boostedQueryCostCredits: 0.5,
    availableAssistantVariants: ['lite'],
    dataShared: true,
    eventsAccess: 'limited',
    maxUsers: 1,
    forecasts: false,
    alertsAndWebhooks: false,
    dataFillMaxPoints: 1000,
    dataFillCreditCostPerThousandPoints: 1,
  },
  plus: {
    sharedMaxDataPointsPerUser: 500_000,
    dataRetentionDays: 365,
    maxDevices: 2,
    maxLocations: 1,
    maxAdditionalUsersAccess: 0,
    sharedMonthlyCreditsPerUser: 0,
    sharedMaxAdditionalCredits: 200,
    queryCostCredits: 0,
    boostedQueryCostCredits: 0.5,
    availableAssistantVariants: ['lite'],
    dataShared: true,
    eventsAccess: 'limited',
    maxUsers: 1,
    forecasts: false,
    alertsAndWebhooks: true,
    dataFillMaxPoints: 10_000,
    dataFillCreditCostPerThousandPoints: 0.75,
  },
  pro: {
    sharedMaxDataPointsPerUser: 10_000_000,
    dataRetentionDays: 365,
    maxDevices: 15,
    maxLocations: 3,
    maxAdditionalUsersAccess: 'team',
    sharedMonthlyCreditsPerUser: 500,
    sharedMaxAdditionalCredits: 1000,
    queryCostCredits: 0,
    boostedQueryCostCredits: 0.25,
    availableAssistantVariants: ['lite', 'standard'],
    dataShared: true,
    eventsAccess: 'standard',
    maxUsers: 5,
    forecasts: true,
    alertsAndWebhooks: true,
    dataFillMaxPoints: 500_000,
    dataFillCreditCostPerThousandPoints: 0.5,
  },
  ultra: {
    sharedMaxDataPointsPerUser: 50_000_000,
    dataRetentionDays: 1095,
    maxDevices: 50,
    maxLocations: 10,
    maxAdditionalUsersAccess: 'team',
    sharedMonthlyCreditsPerUser: 2500,
    sharedMaxAdditionalCredits: 5000,
    queryCostCredits: 0,
    boostedQueryCostCredits: 0.15,
    availableAssistantVariants: ['lite', 'standard', 'ultra'],
    dataShared: false,
    eventsAccess: 'standard',
    maxUsers: ULTRA_INCLUDED_USERS,
    extraUserAddonPriceAud: ULTRA_EXTRA_USER_PRICE_AUD,
    extraUserAddonYearlyPriceAud: ULTRA_EXTRA_USER_YEARLY_PRICE_AUD,
    forecasts: true,
    alertsAndWebhooks: true,
    dataFillMaxPoints: 5_000_000,
    dataFillCreditCostPerThousandPoints: 0.35,
  },
};
