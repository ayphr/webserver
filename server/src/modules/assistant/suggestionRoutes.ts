import { getPlanTier } from '@common';
import { json } from '../../lib/http';
import { requireAuth } from '../../api/auth';
import { getAssistantState } from './stateRepository';
import { getTeamForUser } from '../teams/repository';
import { generateAssistantSuggestion } from './suggestion';

export const handleAssistantSuggestionGet = requireAuth(async (request, user) => {
  const team = await getTeamForUser(user);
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
