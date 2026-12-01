import { describe, expect, test } from 'bun:test';
import { createDefaultAssistantState, type AssistantMessage, type AssistantState } from '@common';
import { buildAssistantContextUpdate, mergeStreamResults, serverOwnedChatFields } from './assistant';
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

test('server compaction metadata overrides client values', () => {
  const serverChat = {
    id: 'chat-1',
    title: 'Chat',
    folderId: null,
    mode: 'chat' as const,
    messages: [],
    createdAt: 1,
    updatedAt: 2,
    contextSummary: 'Server summary',
    compactedThroughMessageId: 4,
    compactions: [{ createdAt: 3, compactedThroughMessageId: 4, beforeTokens: 344_000, afterTokens: 12_000 }],
    checklist: {
      title: 'Server checklist',
      items: [{ id: 'one', text: 'Server item', completed: false }],
      updatedAt: 3,
    },
  };
  const clientChat = {
    ...serverChat,
    contextSummary: 'Client summary',
    compactedThroughMessageId: 2,
    compactions: [{ createdAt: 9, compactedThroughMessageId: 2, beforeTokens: 1, afterTokens: 1 }],
  };

  expect(serverOwnedChatFields(serverChat, clientChat)).toMatchObject({
    contextSummary: 'Server summary',
    compactedThroughMessageId: 4,
    compactions: serverChat.compactions,
    checklist: serverChat.checklist,
  });
  expect(serverOwnedChatFields(undefined, clientChat).compactions).toBeUndefined();
  expect(serverOwnedChatFields(undefined, clientChat).checklist).toBeUndefined();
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
