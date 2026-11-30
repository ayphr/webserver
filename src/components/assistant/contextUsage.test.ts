import { describe, expect, test } from 'bun:test';
import type { AssistantChat } from '@common';
import { buildFallbackContextUsage } from './contextUsage';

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

  test('uses live messages when server chat data is unavailable', () => {
    const usage = buildFallbackContextUsage({
      chat: undefined,
      messages: chat.messages,
      chatId: 'c1',
      variant: 'standard',
    });
    expect(usage?.chatId).toBe('c1');
    expect(usage?.messageCount).toBe(1);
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
