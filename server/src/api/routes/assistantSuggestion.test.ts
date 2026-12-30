import { describe, expect, mock, test } from 'bun:test';
import type { AssistantState } from '@common';

const state: AssistantState = {
  activeChatId: 'c1',
  activeFolderId: null,
  activeMode: 'chat',
  folders: [],
  chats: [{
    id: 'c1', title: 'Launch plan', folderId: null, mode: 'chat',
    messages: [{ id: 1, role: 'user', content: 'Draft a launch plan', createdAt: 1 }],
    createdAt: 1, updatedAt: 2,
  }],
  preferences: {
    defaultVariant: 'standard', sendShortcut: 'enter', permissionLevel: 'never-ask',
    notificationLevel: 'always', allowedTools: [], chatRetentionDays: 0,
    piiRedactionEnabled: true,
  },
};

const generate = mock(async () => 'Draft the rollout checklist');
const getAssistantState = mock(async () => state);
const getTeamForUser = mock(async () => ({ tier: 'plus' }));

mock.module('../auth', () => ({
  requireAuth: (handler: (...args: unknown[]) => unknown) =>
    async (request: Request, params: Record<string, unknown>) =>
      handler(request, { uuid: 'user-1', teamId: 'team-1' }, params),
}));
mock.module('../../lib/db', () => ({ getAssistantState }));
mock.module('../../lib/db/teams', () => ({ getTeamForUser }));
mock.module('../../lib/assistantSuggestion', () => ({
  generateAssistantSuggestion: generate,
}));
mock.module('../../lib/featureFlags', () => ({
  isFeatureFlagEnabled: async () => true,
}));

// router.test.ts imports the route through router.ts, caching it with the real requireAuth.
// The query loads a fresh copy so the auth mock above applies.
const routeModulePath = './assistantSuggestion?route-test';

describe('handleAssistantSuggestionGet', () => {
  test('returns the generated suggestion', async () => {
    const { handleAssistantSuggestionGet } = (await import(routeModulePath)) as typeof import('./assistantSuggestion');
    const response = await handleAssistantSuggestionGet(
      new Request('http://localhost/api/assistant/suggestion'),
      {} as never,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ suggestion: 'Draft the rollout checklist' });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith(
      'user-1',
      state.chats,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(getAssistantState).toHaveBeenCalledTimes(1);
  });

  test('free tier returns null without reading assistant state', async () => {
    generate.mockClear();
    getAssistantState.mockClear();
    getTeamForUser.mockReset();
    getTeamForUser.mockImplementation(async () => ({ tier: 'free' }));
    const { handleAssistantSuggestionGet } = (await import(routeModulePath)) as typeof import('./assistantSuggestion');

    const response = await handleAssistantSuggestionGet(
      new Request('http://localhost/api/assistant/suggestion'),
      {} as never,
    );

    expect(await response.json()).toEqual({ suggestion: null });
    expect(getAssistantState).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });
});
