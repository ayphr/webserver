import type { Team } from '@common';
import { PLAN_FEATURES } from '@common';

/** Pure plan user-limit calculation (flat per-team subscription, not per-seat). */
export function getTeamSeatLimit(team: Team, _memberCount?: number): number {
  return PLAN_FEATURES[team.tier]?.maxUsers ?? 1;
}

export function getSharedSeatCount(_team: Team, memberCount: number): number {
  return Math.max(1, memberCount);
}
