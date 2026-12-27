import { describe, expect, it } from 'bun:test';
import type { Team } from '@common';
import { getTeamSmsLimit, teamSupportsAlertsAndWebhooks } from './planAccess';

function teamWithTier(tier: Team['tier'], subscriptionStatus?: Team['subscriptionStatus']): Team {
  return {
    id: `team-${tier}`,
    managerUuid: 'manager-1',
    tier,
    ...(subscriptionStatus ? { subscriptionStatus } : {}),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
}

describe('teamSupportsAlertsAndWebhooks', () => {
  it('allows Plus, Pro, and Business', () => {
    expect(teamSupportsAlertsAndWebhooks(teamWithTier('plus'))).toBe(true);
    expect(teamSupportsAlertsAndWebhooks(teamWithTier('pro'))).toBe(true);
    expect(teamSupportsAlertsAndWebhooks(teamWithTier('business'))).toBe(true);
  });

  it('denies free and users without a team', () => {
    expect(teamSupportsAlertsAndWebhooks(null)).toBe(false);
    expect(teamSupportsAlertsAndWebhooks(teamWithTier('free'))).toBe(false);
  });
});

describe('getTeamSmsLimit', () => {
  it('caps SMS limit at 5 during free trials', () => {
    expect(getTeamSmsLimit(teamWithTier('pro', 'trialing'))).toBe(5);
    expect(getTeamSmsLimit(teamWithTier('business', 'trialing'))).toBe(5);
    expect(getTeamSmsLimit(teamWithTier('plus', 'trialing'))).toBe(0);
  });

  it('returns full monthly limit for active subscriptions', () => {
    expect(getTeamSmsLimit(teamWithTier('pro', 'active'))).toBe(50);
    expect(getTeamSmsLimit(teamWithTier('business', 'active'))).toBe(200);
  });
});
