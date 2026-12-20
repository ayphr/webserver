import { describe, expect, test } from 'bun:test';
import { createDefaultAssistantState, type AssistantMessage, type AssistantState } from '@common';
import { buildAssistantContextUpdate, buildAssistantStateUpsert, mergeStreamResults } from './assistant';
import type { StreamResultRecord } from './internal';

const assistantMessage = (id: number, content: string, createdAt = 2): AssistantMessage => ({
  id,
  role: 'assistant',
  content,
  createdAt,
  variant: 'standard',
});

const userMessage = (id: number, content: string): AssistantMessage => ({
  id,
  role: 'user',
  content,
  createdAt: 1,
});

const record = (chatId: string, messageId: number): StreamResultRecord => ({
  chatId,
  messageId,
  chatTitle: 'Server task',
  mode: 'task',
  userMessage: userMessage(messageId - 1, 'Do the task'),
  assistantMessage: assistantMessage(messageId, 'Server response'),
  createdAt: 1,
  updatedAt: 3,
});

describe('mergeStreamResults', () => {
  test('returns the original state when there are no server results', () => {
    const state = createDefaultAssistantState();
    expect(mergeStreamResults(state, {})).toBe(state);
    expect(mergeStreamResults(state, undefined)).toBe(state);
  });

  test('recreates a missing chat from the server result for deep links', () => {
    const state: AssistantState = createDefaultAssistantState();
    const merged = mergeStreamResults(state, { 'chat-1:2': record('chat-1', 2) });

    expect(merged.chats).toHaveLength(1);
    expect(merged.chats[0]).toMatchObject({
      id: 'chat-1',
      title: 'Server task',
      mode: 'task',
    });
    expect(merged.chats[0]?.messages.map((message) => message.content)).toEqual([
      'Do the task',
      'Server response',
    ]);
  });

  test('replaces a stale client placeholder while keeping client feedback', () => {
    const base = createDefaultAssistantState();
    const state: AssistantState = {
      ...base,
      chats: [
        {
          id: 'chat-1',
          title: 'Client title',
          folderId: null,
          mode: 'task',
          createdAt: 1,
          updatedAt: 2,
          messages: [
            userMessage(1, 'Do the task')!,
            { ...assistantMessage(2, ''), error: 'Stream disconnected', feedback: 'like' },
          ],
        },
      ],
    };
    const merged = mergeStreamResults(state, { 'chat-1:2': record('chat-1', 2) });

    expect(merged.chats[0]).toMatchObject({ title: 'Client title', updatedAt: 3 });
    expect(merged.chats[0]?.messages[1]).toMatchObject({
      id: 2,
      content: 'Server response',
      feedback: 'like',
    });
    expect(merged.chats[0]?.messages[1]?.error).toBeUndefined();
  });

  test('preserves compaction metadata when merging stream results', () => {
    const base = createDefaultAssistantState();
    const event = {
      createdAt: 3,
      compactedThroughMessageId: 1,
      beforeTokens: 344_000,
      afterTokens: 12_000,
    };
    const state: AssistantState = {
      ...base,
      chats: [
        {
          id: 'chat-1',
          title: 'Client title',
          folderId: null,
          mode: 'task',
          createdAt: 1,
          updatedAt: 2,
          messages: [userMessage(1, 'Do the task')!],
          contextSummary: 'Earlier summary',
          compactedThroughMessageId: 1,
          compactions: [event],
        },
      ],
    };
    const merged = mergeStreamResults(state, { 'chat-1:2': record('chat-1', 2) });

    expect(merged.chats[0]?.contextSummary).toBe('Earlier summary');
    expect(merged.chats[0]?.compactedThroughMessageId).toBe(1);
    expect(merged.chats[0]?.compactions).toEqual([event]);
  });

  test('does not resurrect messages explicitly removed by the client', () => {
    const base = createDefaultAssistantState();
    const state: AssistantState = {
      ...base,
      chats: [
        {
          id: 'chat-1',
          title: 'Server task',
          folderId: null,
          mode: 'task',
          createdAt: 1,
          updatedAt: 4,
          messages: [],
        },
      ],
    };
    const merged = mergeStreamResults(state, { 'chat-1:2': record('chat-1', 2) });

    expect(merged.chats[0]?.messages).toEqual([]);
  });

  test('keeps results from concurrent streams separately', () => {
    const state = createDefaultAssistantState();
    const merged = mergeStreamResults(state, {
      'chat-1:2': record('chat-1', 2),
      'chat-2:4': record('chat-2', 4),
    });

    expect(merged.chats).toHaveLength(2);
    expect(merged.chats.find((chat) => chat.id === 'chat-1')?.messages[1]?.content).toBe('Server response');
    expect(merged.chats.find((chat) => chat.id === 'chat-2')?.messages[1]?.content).toBe('Server response');
  });
});

test('builds one atomic update for summary, marker, and event', () => {
  const event = { createdAt: 10, compactedThroughMessageId: 4, beforeTokens: 344_000, afterTokens: 12_000 };
  const update = buildAssistantContextUpdate(
    { contextSummary: 'Summary', compactedThroughMessageId: 4 },
    event,
  );

  expect(update.$set).toMatchObject({
    'chats.$[chat].contextSummary': 'Summary',
    'chats.$[chat].compactedThroughMessageId': 4,
  });
  expect((update.$push as Record<string, unknown>)?.['chats.$[chat].compactions']).toEqual({
    $each: [event],
    $slice: -50,
  });
  expect(update.$slice).toBeUndefined();
});

describe('buildAssistantStateUpsert', () => {
  test('never overlaps keys between $set and $setOnInsert', () => {
    const cases: Array<Record<string, unknown>> = [
      { preferences: { defaultVariant: 'standard' } },
      { activeChatId: 'chat-1', activeFolderId: null, activeMode: 'chat' },
      { folders: [], activeFolderId: 'folder-1' },
      { chats: [], activeChatId: 'chat-1', activeMode: 'task' },
      { 'streamResults.chat-1:2': record('chat-1', 2) },
    ];

    for (const setFields of cases) {
      const update = buildAssistantStateUpsert('user-1', setFields, new Date(100));
      const setKeys = Object.keys(update.$set);
      const insertKeys = Object.keys(update.$setOnInsert);

      for (const insertKey of insertKeys) {
        const overlaps = setKeys.some(
          (setKey) =>
            setKey === insertKey ||
            setKey.startsWith(`${insertKey}.`) ||
            insertKey.startsWith(`${setKey}.`),
        );
        expect(overlaps).toBe(false);
      }
      expect(update.$setOnInsert.userUuid).toBe('user-1');
      expect(update.$set.updatedAt).toEqual(new Date(100));
    }
  });

  test('omits parent key from $setOnInsert when $set uses a nested dot path', () => {
    const update = buildAssistantStateUpsert('user-1', { 'preferences.defaultVariant': 'lite' });
    expect(update.$setOnInsert.preferences).toBeUndefined();
    expect(update.$set['preferences.defaultVariant']).toBe('lite');
  });
});
