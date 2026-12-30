import type { ClientFeatureFlagsPayload, PublicGlobalFeatureFlagsPayload } from '@common';
import { json } from '../../lib/http';
import {
  buildTeamEvaluationContext,
  buildUserEvaluationContext,
  evaluateFlagsForContext,
  getGlobalFeatureFlags,
  pickClientFlags,
} from '../../lib/featureFlags';
import { getTeamForUser } from '../../lib/db/teams';
import { requireAuth } from '../auth';

export const handleSystemFlagsStatus = async () => {
  const { flags, stackVersion } = await getGlobalFeatureFlags();
  const payload: PublicGlobalFeatureFlagsPayload = {
    flags: pickClientFlags(flags, 'global'),
    stackVersion,
    evaluatedAt: new Date().toISOString(),
  };
  return json(payload);
};

export const handleClientFlagsGet = requireAuth(
  async (_request, user) => {
    const team = await getTeamForUser(user);
    const evaluated = await evaluateFlagsForContext({
      scope: 'full',
      user: buildUserEvaluationContext(user),
      team: buildTeamEvaluationContext(team),
    });
    const payload: ClientFeatureFlagsPayload = {
      flags: pickClientFlags(evaluated.flags, 'full'),
      teamId: team?.id ?? null,
      stackVersion: evaluated.stackVersion,
      evaluatedAt: new Date().toISOString(),
    };
    return json(payload);
  },
  { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true },
);
