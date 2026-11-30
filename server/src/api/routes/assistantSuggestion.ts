import { getPlanTier } from '@common';
import { json } from '../../lib/http';
import { requireAuth } from '../auth';
import { getAssistantState } from '../../lib/db';
import { getTeamForUser } from '../../lib/db/teams';

function trimText(value: string, maxLength: number): string {
  return value.length <= maxLength ? value : `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

function cleanTitle(value: string | undefined): string | null {
  const trimmed = value?.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  if (/^(new chat|untitled|assistant)$/i.test(trimmed)) return null;
  return trimText(trimmed, 56);
}

function cleanPrompt(value: string | undefined): string | null {
  const trimmed = value?.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  return trimText(trimmed, 72);
}

export const handleAssistantSuggestionGet = requireAuth(async (_request, user) => {
  const team = await getTeamForUser(user);
  if (getPlanTier(team?.tier ?? 'free') === 'free') {
    return json({ suggestion: null });
  }

  const state = await getAssistantState(user.uuid);
  if (!state) return json({ suggestion: null });

  const recentChats = [...state.chats]
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .slice(0, 8);

  for (const chat of recentChats) {
    const lastUser = [...chat.messages].reverse().find((message) => message.role === 'user');
    const lastAssistant = [...chat.messages].reverse().find((message) => message.role === 'assistant');
    const prompt = cleanPrompt(lastUser?.content);
    const title = cleanTitle(chat.title);

    if (prompt && !lastAssistant) {
      return json({ suggestion: `Finish: ${prompt}` });
    }
    if (title) {
      return json({ suggestion: `Continue working on ${title}` });
    }
    if (prompt) {
      return json({ suggestion: `Follow up on: ${prompt}` });
    }
  }

  return json({ suggestion: null });
});