import type { AssistantVariant } from './assistant';
import type { SubscriptionTier } from './subscription';

export type PlanTier = 'free' | SubscriptionTier;

export const PLAN_NAMES: Record<PlanTier, string> = {
  free: 'Free',
  plus: 'Plus',
  pro: 'Pro',
  business: 'Business',
};

export const BUSINESS_INCLUDED_USERS = 15;
export const BUSINESS_EXTRA_USER_PRICE_AUD = 5;
export const BUSINESS_EXTRA_USER_YEARLY_PRICE_AUD = 60;
/** Team credit allowance cap while a subscription is on a free trial. */
export const TRIAL_TEAM_CREDITS_CAP = 40;
/** Monthly SMS alert cap while a subscription is on a free trial. */
export const TRIAL_SMS_LIMIT = 5;

export type PlanFeatures = {
  sharedMaxDataPointsPerUser: number;
  dataRetentionDays: number;
  maxDevices: number;
  maxLocations: number;
  sharedMonthlyCreditsPerUser: number;
  sharedMaxAdditionalCredits: number;
  queryCostCredits: number;
  boostedQueryCostCredits: number;
  availableAssistantVariants: AssistantVariant[];
  maxUsers: number;
  /** Monthly per-user addon price (AUD) for users above maxUsers. */
  extraUserAddonPriceAud?: number;
  /** Yearly per-user addon price (AUD) for users above maxUsers when billed yearly. */
  extraUserAddonYearlyPriceAud?: number;
  forecasts: boolean;
  alertsAndWebhooks: boolean;
  /** Included high-priority SMS alerts per calendar month (UTC). */
  smsAlertingPerMonth: number;
  /** Maximum verified SMS phone numbers a team can configure. */
  maxSmsNumbers: number;
  /** Automated reporting support (Pro and Business plans). */
  automatedReports: boolean;
  /** Maximum number of automated report schedules per team. */
  maxAutomatedReports: number;
  /** Hosted team MCP server with OAuth 2.0 support (paid plans). */
  mcpServer: boolean;
  dataFillMaxPoints: number;
  /** Support queue priority for paid plans (Pro = high, Business = urgent). */
  supportPriority: 'normal' | 'high' | 'urgent';
};

export const PLAN_FEATURES: Record<PlanTier, PlanFeatures> = {
  free: {
    sharedMaxDataPointsPerUser: 75_000,
    dataRetentionDays: 14,
    maxDevices: 2,
    maxLocations: 1,
    sharedMonthlyCreditsPerUser: 0,
    sharedMaxAdditionalCredits: 200,
    queryCostCredits: 0,
    boostedQueryCostCredits: 0.5,
    availableAssistantVariants: ['lite'],
    maxUsers: 1,
    forecasts: false,
    alertsAndWebhooks: false,
    smsAlertingPerMonth: 0,
    maxSmsNumbers: 0,
    automatedReports: false,
    maxAutomatedReports: 0,
    mcpServer: false,
    dataFillMaxPoints: 1000,
    supportPriority: 'normal',
  },
  plus: {
    sharedMaxDataPointsPerUser: 500_000,
    dataRetentionDays: 365,
    maxDevices: 5,
    maxLocations: 1,
    sharedMonthlyCreditsPerUser: 0,
    sharedMaxAdditionalCredits: 200,
    queryCostCredits: 0,
    boostedQueryCostCredits: 0.5,
    availableAssistantVariants: ['lite'],
    maxUsers: 1,
    forecasts: false,
    alertsAndWebhooks: true,
    smsAlertingPerMonth: 0,
    maxSmsNumbers: 0,
    automatedReports: false,
    maxAutomatedReports: 0,
    mcpServer: true,
    dataFillMaxPoints: 10_000,
    supportPriority: 'normal',
  },
  pro: {
    sharedMaxDataPointsPerUser: 10_000_000,
    dataRetentionDays: 730,
    maxDevices: 15,
    maxLocations: 3,
    sharedMonthlyCreditsPerUser: 250,
    sharedMaxAdditionalCredits: 1000,
    queryCostCredits: 0,
    boostedQueryCostCredits: 0.5,
    availableAssistantVariants: ['lite', 'standard'],
    maxUsers: 5,
    forecasts: true,
    alertsAndWebhooks: true,
    smsAlertingPerMonth: 50,
    maxSmsNumbers: 1,
    automatedReports: true,
    maxAutomatedReports: 3,
    mcpServer: true,
    dataFillMaxPoints: 500_000,
    supportPriority: 'high',
  },
  business: {
    sharedMaxDataPointsPerUser: 50_000_000,
    dataRetentionDays: 1095,
    maxDevices: 50,
    maxLocations: 15,
    sharedMonthlyCreditsPerUser: 750,
    sharedMaxAdditionalCredits: 5000,
    queryCostCredits: 0,
    boostedQueryCostCredits: 0.5,
    availableAssistantVariants: ['lite', 'standard', 'ultra'],
    maxUsers: BUSINESS_INCLUDED_USERS,
    extraUserAddonPriceAud: BUSINESS_EXTRA_USER_PRICE_AUD,
    extraUserAddonYearlyPriceAud: BUSINESS_EXTRA_USER_YEARLY_PRICE_AUD,
    forecasts: true,
    alertsAndWebhooks: true,
    smsAlertingPerMonth: 200,
    maxSmsNumbers: 5,
    automatedReports: true,
    maxAutomatedReports: 10,
    mcpServer: true,
    dataFillMaxPoints: 5_000_000,
    supportPriority: 'urgent',
  },
};
