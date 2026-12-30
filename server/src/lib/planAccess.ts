import { TRIAL_SMS_LIMIT, type PlanFeatures, type Team, type User } from '@common';
import { getPlanFeatures } from '@common';
import { json } from './http';
import { getTeamContext } from './teamContext';

const ALERTS_PLAN_ERROR = 'Alerts and webhooks require a Plus or team plan';
const SMS_PLAN_ERROR = 'SMS alerting requires a Pro or Business plan';
const REPORTS_PLAN_ERROR = 'Automated reports require a Pro or Business plan';

/** Plan features for the scope a user is operating in (their team, or free). */
export function getTeamPlanFeatures(team: Team | null): PlanFeatures {
  return getPlanFeatures(team?.tier ?? 'free');
}

export function teamSupportsAlertsAndWebhooks(team: Team | null): boolean {
  return getTeamPlanFeatures(team).alertsAndWebhooks;
}

export function getTeamSmsLimit(team: Team | null): number {
  const planLimit = getTeamPlanFeatures(team).smsAlertingPerMonth;
  if (team?.subscriptionStatus === 'trialing') {
    return Math.min(planLimit, TRIAL_SMS_LIMIT);
  }
  return planLimit;
}

export function getTeamMaxSmsNumbers(team: Team | null): number {
  return getTeamPlanFeatures(team).maxSmsNumbers;
}

export function teamSupportsSmsAlerting(team: Team | null): boolean {
  const features = getTeamPlanFeatures(team);
  return features.smsAlertingPerMonth > 0 && features.maxSmsNumbers > 0;
}

export function teamSupportsAutomatedReports(team: Team | null): boolean {
  return getTeamPlanFeatures(team).automatedReports;
}

export function getTeamMaxAutomatedReports(team: Team | null): number {
  return getTeamPlanFeatures(team).maxAutomatedReports;
}

export function teamSupportsMcpServer(team: Team | null): boolean {
  return getTeamPlanFeatures(team).mcpServer;
}

const MCP_PLAN_ERROR = 'MCP server requires a paid plan (Plus, Pro, or Business)';

/** Shared 403 guard for MCP server endpoints. */
export function requireMcpPlan(team: Team | null): Response | null {
  return teamSupportsMcpServer(team) ? null : json({ error: MCP_PLAN_ERROR }, 403);
}

/** Shared 403 guard for every alerts/integrations endpoint. */
export async function requireAlertsAndWebhooksPlan(user: User): Promise<Response | null> {
  const { team } = await getTeamContext(user);
  return teamSupportsAlertsAndWebhooks(team) ? null : json({ error: ALERTS_PLAN_ERROR }, 403);
}

/** Shared 403 guard for SMS alerting endpoints. */
export async function requireSmsAlertingPlan(user: User): Promise<Response | null> {
  const { team } = await getTeamContext(user);
  return teamSupportsSmsAlerting(team) ? null : json({ error: SMS_PLAN_ERROR }, 403);
}

/** Shared 403 guard for automated reporting endpoints. */
export async function requireAutomatedReportsPlan(user: User): Promise<Response | null> {
  const { team } = await getTeamContext(user);
  return teamSupportsAutomatedReports(team) ? null : json({ error: REPORTS_PLAN_ERROR }, 403);
}
