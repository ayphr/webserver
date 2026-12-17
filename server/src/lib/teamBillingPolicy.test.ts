import { describe, expect, test } from 'bun:test';
import type { Team } from '@common';
import { getSharedSeatCount, getTeamSeatLimit } from './teamBillingPolicy';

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
  test('uses plan maxUsers for seat limit regardless of seats field', () => {
    expect(getTeamSeatLimit(team({ tier: 'free' }), 4)).toBe(1);
    expect(getTeamSeatLimit(team({ tier: 'plus', seats: 2, stripeSubscriptionId: 'sub-1' }), 4)).toBe(5);
    expect(getTeamSeatLimit(team({ tier: 'ultra' }), 10)).toBe(Number.POSITIVE_INFINITY);
  });

  test('uses memberCount for getSharedSeatCount', () => {
    expect(getSharedSeatCount(team(), 4)).toBe(4);
    expect(getSharedSeatCount(team({ seats: 3, stripeSubscriptionId: 'sub-1', tier: 'plus' }), 8)).toBe(8);
  });
});
