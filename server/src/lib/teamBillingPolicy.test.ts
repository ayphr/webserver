import { describe, expect, test } from 'bun:test';
import type { Team } from '@common';
import { getExtraUserCount, getSharedSeatCount, getTeamSeatLimit } from './teamBillingPolicy';

function team(overrides: Partial<Team> = {}): Team {
  return {
    id: 'team-1',
    name: 'Test Team',
    managerUuid: 'user-1',
    tier: 'free',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('teamBillingPolicy', () => {
  test('uses plan maxUsers for seat limit and allows extra users on business', () => {
    expect(getTeamSeatLimit(team({ tier: 'free' }), 4)).toBe(1);
    expect(getTeamSeatLimit(team({ tier: 'plus', seats: 2, stripeSubscriptionId: 'sub-1' }), 4)).toBe(1);
    expect(getTeamSeatLimit(team({ tier: 'pro', seats: 2, stripeSubscriptionId: 'sub-1' }), 4)).toBe(5);
    expect(getTeamSeatLimit(team({ tier: 'business' }), 10)).toBe(Number.POSITIVE_INFINITY);
  });

  test('computes billable extra users only for business above 15 members', () => {
    expect(getExtraUserCount(team({ tier: 'free' }), 3)).toBe(0);
    expect(getExtraUserCount(team({ tier: 'plus' }), 3)).toBe(0);
    expect(getExtraUserCount(team({ tier: 'pro' }), 6)).toBe(0);
    expect(getExtraUserCount(team({ tier: 'business' }), 15)).toBe(0);
    expect(getExtraUserCount(team({ tier: 'business' }), 18)).toBe(3);
  });

  test('uses memberCount for getSharedSeatCount', () => {
    expect(getSharedSeatCount(team(), 4)).toBe(4);
    expect(getSharedSeatCount(team({ seats: 3, stripeSubscriptionId: 'sub-1', tier: 'pro' }), 8)).toBe(8);
  });
});
