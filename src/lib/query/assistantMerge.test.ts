import { describe, expect, test } from 'bun:test';
import type { AssistantState } from '@common';
import { mergeAssistantState } from './assistantMerge';

const baseState: AssistantState = {
  activeChatId: 'c1',
  activeFolderId: null,
  activeMode: 'chat',
  folders: [],
  chats: [{ id: 'c1', title: 'Draft', folderId: null, mode: 'chat', messages: [], createdAt: 1, updatedAt: 2 }],
  preferences: { defaultVariant: 'standard', sendShortcut: 'enter', permissionLevel: 'always-ask', notificationLevel: 'always', allowedTools: [], chatRetentionDays: 0, piiRedactionEnabled: true },
};

describe('mergeAssistantState', () => {
  test('local dirty chat wins over stale server refetch', () => {
    const local = baseState;
    const server: AssistantState = {
      ...baseState,
      chats: [{ ...baseState.chats[0], title: 'Old', updatedAt: 1 }],
    };

    const merged = mergeAssistantState(local, server, { dirtyChatIds: ['c1'] });
    expect(merged.chats[0].title).toBe('Draft');
  });

  test('server wins for clean chats', () => {
    const local = baseState;
    const server: AssistantState = { ...baseState, chats: [{ ...baseState.chats[0], title: 'Server', updatedAt: 3 }] };
    const merged = mergeAssistantState(local, server, { dirtyChatIds: [] });
    expect(merged.chats[0].title).toBe('Server');
  });
});

test('dirty local chat keeps server compaction metadata', () => {
  const oldEvent = { createdAt: 1, compactedThroughMessageId: 2, beforeTokens: 900, afterTokens: 100 };
  const newEvent = { createdAt: 3, compactedThroughMessageId: 8, beforeTokens: 800, afterTokens: 120 };
  const local: AssistantState = {
    ...baseState,
    chats: [{
      ...baseState.chats[0]!,
      contextSummary: 'old summary',
      compactedThroughMessageId: 2,
      compactions: [oldEvent],
    }],
  };
  const server: AssistantState = {
    ...baseState,
    chats: [{
      ...baseState.chats[0]!,
      contextSummary: 'new summary',
      compactedThroughMessageId: 8,
      compactions: [newEvent],
    }],
  };

  const merged = mergeAssistantState(local, server, { dirtyChatIds: ['c1'] });
  expect(merged.chats[0]?.contextSummary).toBe('new summary');
  expect(merged.chats[0]?.compactedThroughMessageId).toBe(8);
  expect(merged.chats[0]?.compactions).toEqual([newEvent]);
});

test('server absence clears stale compaction metadata on dirty chat', () => {
  const local: AssistantState = {
    ...baseState,
    chats: [{
      ...baseState.chats[0]!,
      contextSummary: 'stale',
      compactedThroughMessageId: 4,
      compactions: [{
        createdAt: 1,
        compactedThroughMessageId: 4,
        beforeTokens: 900,
        afterTokens: 100,
      }],
    }],
  };

  const merged = mergeAssistantState(local, baseState, { dirtyChatIds: ['c1'] });
  expect(merged.chats[0]?.contextSummary).toBeUndefined();
  expect(merged.chats[0]?.compactedThroughMessageId).toBeUndefined();
  expect(merged.chats[0]?.compactions).toBeUndefined();
});

test('dirty local chat keeps server checklist data', () => {
  const local: AssistantState = {
    ...baseState,
    chats: [{ ...baseState.chats[0]!, checklist: { title: 'Old', items: [], updatedAt: 1 } }],
  };
  const server: AssistantState = {
    ...baseState,
    chats: [{
      ...baseState.chats[0]!,
      checklist: {
        title: 'Current plan',
        items: [{ id: 'item-1', text: 'Verify the release', completed: false }],
        updatedAt: 2,
      },
    }],
  };

  expect(mergeAssistantState(local, server, { dirtyChatIds: ['c1'] }).chats[0]?.checklist).toEqual(
    server.chats[0]?.checklist,
  );
});

test('dirty local-only chat drops stale compaction metadata but keeps local content', () => {
  const local: AssistantState = {
    ...baseState,
    chats: [{
      ...baseState.chats[0]!,
      id: 'local-only',
      title: 'Local draft',
      messages: [{ id: 1, role: 'user', content: 'Keep me', createdAt: 1 }],
      contextSummary: 'stale summary',
      compactedThroughMessageId: 4,
      compactions: [{
        createdAt: 1,
        compactedThroughMessageId: 4,
        beforeTokens: 900,
        afterTokens: 100,
      }],
    }],
  };

  const merged = mergeAssistantState(local, baseState, { dirtyChatIds: ['local-only'] });
  const chat = merged.chats.find((candidate) => candidate.id === 'local-only');
  expect(chat?.title).toBe('Local draft');
  expect(chat?.messages).toEqual([{ id: 1, role: 'user', content: 'Keep me', createdAt: 1 }]);
  expect(chat?.contextSummary).toBeUndefined();
  expect(chat?.compactedThroughMessageId).toBeUndefined();
  expect(chat?.compactions).toBeUndefined();
});
