import type { Team } from '@common';
import { PLAN_FEATURES } from '@common';

/**
 * Pure plan user-limit calculation.
 * Business supports unlimited extra users billed via the monthly addon above `maxUsers` (15).
 */
export function getTeamSeatLimit(team: Team, _memberCount?: number): number {
  const features = PLAN_FEATURES[team.tier];
  if (!features) return 1;
  if (features.extraUserAddonPriceAud != null) return Number.POSITIVE_INFINITY;
  return features.maxUsers;
}

/** Number of billable extra users above the plan's included user limit. */
export function getExtraUserCount(team: Pick<Team, 'tier'>, memberCount: number): number {
  const features = PLAN_FEATURES[team.tier];
  if (!features || features.extraUserAddonPriceAud == null) return 0;
  return Math.max(0, Math.floor(memberCount) - features.maxUsers);
}

export function getSharedSeatCount(_team: Team, memberCount: number): number {
  return Math.max(1, memberCount);
}
