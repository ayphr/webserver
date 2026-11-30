import { describe, expect, test } from 'bun:test';
import type { AssistantChat } from '@common';
import { buildFallbackContextUsage, getCompactDisabledReason } from './contextUsage';

const chat: AssistantChat = {
  id: 'c1',
  title: 'Chat',
  folderId: null,
  mode: 'chat',
  messages: [{ id: 1, role: 'user', content: 'hello', createdAt: 1 }],
  createdAt: 1,
  updatedAt: 2,
};

const input = { chat, messages: chat.messages, chatId: 'c1', variant: 'standard' as const };

describe('buildFallbackContextUsage', () => {
  test('returns usage for the active chat', () => {
    const usage = buildFallbackContextUsage(input);
    expect(usage?.chatId).toBe('c1');
    expect(usage?.usedTokens).toBeGreaterThan(0);
    expect(usage?.compacted).toBe(false);
  });

  test('reflects compaction metadata', () => {
    const compacted = buildFallbackContextUsage({
      ...input,
      chat: {
        ...chat,
        contextSummary: 'Earlier work was summarized.',
        compactedThroughMessageId: 1,
      },
    });
    expect(compacted?.compacted).toBe(true);
    expect(compacted?.compactedMessageCount).toBe(1);
    expect(compacted?.includedMessageCount).toBe(0);
  });

  test('uses live messages over stale server chat messages', () => {
    const staleChat: AssistantChat = {
      ...chat,
      messages: [
        { id: 1, role: 'user', content: 'old message', createdAt: 1 },
        { id: 2, role: 'assistant', content: 'older reply', createdAt: 2 },
      ],
    };
    const liveMessages: AssistantChat['messages'] = [
      { id: 9, role: 'user', content: 'live message', createdAt: 9 },
    ];
    const liveInput = {
      messages: liveMessages,
      chatId: 'c1',
      variant: 'standard' as const,
    };
    const usage = buildFallbackContextUsage({ ...liveInput, chat: staleChat });
    const liveOnly = buildFallbackContextUsage({ ...liveInput, chat: undefined });
    const stale = buildFallbackContextUsage({
      messages: staleChat.messages,
      chatId: 'c1',
      variant: 'standard',
    });

    expect(usage?.chatId).toBe('c1');
    expect(usage?.messageCount).toBe(1);
    expect(usage?.includedMessageCount).toBe(1);
    expect(usage?.usedTokens).toBe(liveOnly?.usedTokens);
    expect(usage?.usedTokens).not.toBe(stale?.usedTokens);
  });

  test('returns zero usage while chat data is unavailable', () => {
    const usage = buildFallbackContextUsage({
      chat: undefined,
      messages: [],
      chatId: 'c1',
      variant: 'standard',
    });
    expect(usage?.chatId).toBe('c1');
    expect(usage?.usedTokens).toBe(0);
  });

  test('returns undefined outside a chat', () => {
    expect(buildFallbackContextUsage({
      chat: undefined,
      messages: [],
      chatId: null,
      variant: 'standard',
    })).toBeUndefined();
  });
});

describe('getCompactDisabledReason', () => {
  const messages = (count: number): AssistantChat['messages'] =>
    Array.from({ length: count }, (_, index) => ({
      id: index + 1,
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `message ${index + 1}`,
      createdAt: index + 1,
    }));

  test('disables compact when no messages can be folded', () => {
    const items = messages(8);
    expect(getCompactDisabledReason({ chat: { ...chat, messages: items }, messages: items })).toBe(
      'Nothing to compact yet',
    );
  });

  test('allows compact when older messages can be folded', () => {
    const items = messages(9);
    expect(getCompactDisabledReason({ chat: { ...chat, messages: items }, messages: items })).toBeNull();
  });
});
