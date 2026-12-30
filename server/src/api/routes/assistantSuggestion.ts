import { getPlanTier } from '@common';
import { json } from '../../lib/http';
import { requireAuth } from '../auth';
import { getAssistantState } from '../../lib/db';
import { getTeamForUser } from '../../lib/db/teams';
import { generateAssistantSuggestion } from '../../lib/assistantSuggestion';
import { isFeatureFlagEnabled } from '../../lib/featureFlags';

export const handleAssistantSuggestionGet = requireAuth(async (request, user) => {
  const team = await getTeamForUser(user);
  if (!(await isFeatureFlagEnabled('iris.streamSuggestionsEnabled', { team, user }))) {
    return json({ suggestion: null });
  }
  if (getPlanTier(team?.tier ?? 'free') === 'free') {
    return json({ suggestion: null });
  }

  const state = await getAssistantState(user.uuid);
  if (!state) return json({ suggestion: null });

  const suggestion = await generateAssistantSuggestion(user.uuid, state.chats, {
    signal: request.signal,
  });
  return json({ suggestion });
});
