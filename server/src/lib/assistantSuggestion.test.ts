import { describe, expect, test } from 'bun:test';
import { ASSISTANT_DATA, type AssistantChat, type AssistantContextMessage } from '@common';
import {
  buildAssistantSuggestionCandidates,
  buildAssistantSuggestionMessages,
  generateAssistantSuggestion,
  parseAssistantSuggestionReply,
  type AssistantSuggestionCache,
} from './assistantSuggestion';
import type {
  AssistantModelAdapter,
  AssistantModelDraft,
  AssistantModelRequest,
} from './assistantModel';

const chat = (overrides: Partial<AssistantChat> = {}): AssistantChat => ({
  id: 'c1',
  title: 'Launch plan',
  folderId: null,
  mode: 'chat',
  messages: [
    { id: 1, role: 'user', content: 'Draft a launch plan', createdAt: 1 },
    { id: 2, role: 'assistant', content: 'Start with goals and owners.', createdAt: 2 },
  ],
  createdAt: 1,
  updatedAt: 2,
  ...overrides,
});

const adapter = (
  responses: string[],
  requests: AssistantModelRequest[] = [],
): AssistantModelAdapter => ({
  id: 'test-adapter',
  generate: async (request) => {
    requests.push(request);
    return { content: responses.shift() ?? 'NONE', thinking: [], tools: [] };
  },
});

const fakeCache = () => {
  const store = new Map<string, { value: { value: string | null }; ttl: number }>();
  const cache: AssistantSuggestionCache = {
    get: async (key) => store.get(key)?.value ?? null,
    set: async (key, value, ttl) => {
      store.set(key, { value, ttl });
    },
  };
  return { cache, store };
};

describe('parseAssistantSuggestionReply', () => {
  test('accepts a single suggestion line', () => {
    expect(parseAssistantSuggestionReply('SUGGESTION: Draft the rollout checklist'))
      .toBe('Draft the rollout checklist');
  });

  test('accepts NONE', () => {
    expect(parseAssistantSuggestionReply('NONE')).toBeNull();
  });

  test('rejects malformed, multiline, and overlong replies', () => {
    expect(parseAssistantSuggestionReply('Here is a suggestion')).toBeNull();
    expect(parseAssistantSuggestionReply('SUGGESTION: one\nSUGGESTION: two')).toBeNull();
    expect(parseAssistantSuggestionReply('SUGGESTION: one\u2028SUGGESTION: two')).toBeNull();
    expect(parseAssistantSuggestionReply('SUGGESTION: one\u2029SUGGESTION: two')).toBeNull();
    expect(parseAssistantSuggestionReply(`SUGGESTION: ${'a'.repeat(101)}`)).toBeNull();
  });

  test('keeps a redacted reply within the cap', () => {
    const result = parseAssistantSuggestionReply(`SUGGESTION: a@b.com ${'a'.repeat(92)}`);
    expect(result).not.toBeNull();
    expect(Array.from(result ?? '').length).toBe(100);
    expect(result).not.toContain('a@b.com');
    expect(result).toContain('[email redacted]');
  });
});

describe('buildAssistantSuggestionCandidates', () => {
  test('keeps a meaningful prompt when title is generic', () => {
    const candidates = buildAssistantSuggestionCandidates([
      chat({ title: 'New chat' }),
    ]);
    expect(candidates[0]?.title).toBeUndefined();
    expect(candidates[0]?.prompt).toBe('Draft a launch plan');
  });

  test('skips empty and tool-only chats', () => {
    const empty = chat({ title: 'Untitled', messages: [] });
    const toolOnly = chat({
      title: 'Assistant',
      messages: [{ id: 3, role: 'assistant', content: '', createdAt: 3, tools: [{
        id: 't1', name: 'devices.list', label: 'devices.list', status: 'done',
      }] }],
    });
    expect(buildAssistantSuggestionCandidates([empty, toolOnly])).toEqual([]);
  });

  test('skips a tool-only latest assistant message even with a meaningful title and prompt', () => {
    const candidates = buildAssistantSuggestionCandidates([
      chat({
        messages: [
          { id: 1, role: 'user', content: 'Draft a launch plan', createdAt: 1 },
          { id: 2, role: 'assistant', content: 'Start with goals and owners.', createdAt: 2 },
          { id: 3, role: 'assistant', content: '', createdAt: 3, tools: [{
            id: 't1', name: 'devices.list', label: 'devices.list', status: 'done',
          }] },
        ],
      }),
    ]);
    expect(candidates).toEqual([]);
  });

  test('redacts PII from included chat values', () => {
    const candidates = buildAssistantSuggestionCandidates([
      chat({
        title: 'Call 415-555-0123',
        messages: [
          { id: 1, role: 'user', content: 'Email me at a@b.com', createdAt: 1 },
          { id: 2, role: 'assistant', content: 'Text 415-555-0123', createdAt: 2 },
        ],
      }),
    ]);
    const messages: AssistantContextMessage[] = buildAssistantSuggestionMessages(candidates);
    const text = JSON.stringify(messages);
    expect(candidates[0]?.excerpt).toBe('Text [phone redacted]');
    expect(text).not.toContain('415-555-0123');
    expect(text).not.toContain('Text 415-555-0123');
    expect(text).not.toContain('a@b.com');
    expect(text).toContain('[email redacted]');
    expect(text).toContain('[phone redacted]');
  });

  test('keeps redacted values within candidate caps', () => {
    const candidates = buildAssistantSuggestionCandidates([
      chat({
        title: `a@b.com ${'t'.repeat(48)}`,
        messages: [
          { id: 1, role: 'user', content: `a@b.com ${'u'.repeat(64)}`, createdAt: 1 },
          { id: 2, role: 'assistant', content: `a@b.com ${'s'.repeat(92)}`, createdAt: 2 },
        ],
      }),
    ]);
    const candidate = candidates[0];
    expect(Array.from(candidate?.title ?? '').length).toBe(56);
    expect(Array.from(candidate?.prompt ?? '').length).toBe(72);
    expect(Array.from(candidate?.excerpt ?? '').length).toBe(100);
    expect(JSON.stringify(candidates)).not.toContain('a@b.com');
    expect(JSON.stringify(candidates)).toContain('[email redacted]');
  });
});

describe('generateAssistantSuggestion', () => {
  test('uses nano with tools disabled and returns parsed text', async () => {
    const { cache } = fakeCache();
    const requests: AssistantModelRequest[] = [];
    const controller = new AbortController();
    const result = await generateAssistantSuggestion('user-1', [chat()], {
      adapter: adapter(['SUGGESTION: Draft the rollout checklist'], requests),
      cache,
      signal: controller.signal,
    });

    expect(result).toBe('Draft the rollout checklist');
    expect(requests).toHaveLength(1);
    expect(requests[0]?.variant).toBe('nano');
    expect(requests[0]?.modelId).toBe(ASSISTANT_DATA.nano.model);
    expect(requests[0]?.disableTools).toBe(true);
    expect(requests[0]?.signal).toBe(controller.signal);
    expect(requests[0]?.usage.usedTokens).toBeGreaterThan(0);
  });
});

test('reuses a cached null result', async () => {
  const { cache } = fakeCache();
  const requests: AssistantModelRequest[] = [];
  const first = await generateAssistantSuggestion('user-1', [chat()], {
    adapter: adapter(['NONE'], requests),
    cache,
  });
  const second = await generateAssistantSuggestion('user-1', [chat()], {
    adapter: adapter(['SUGGESTION: another'], requests),
    cache,
  });

  expect(first).toBeNull();
  expect(second).toBeNull();
  expect(requests).toHaveLength(1);
});

test('shares one in-flight generation', async () => {
  const { cache } = fakeCache();
  const requests: AssistantModelRequest[] = [];
  const options = {
    adapter: adapter(['SUGGESTION: Shared result'], requests),
    cache,
  };

  const [first, second] = await Promise.all([
    generateAssistantSuggestion('user-2', [chat()], options),
    generateAssistantSuggestion('user-2', [chat()], options),
  ]);

  expect(first).toBe('Shared result');
  expect(second).toBe('Shared result');
  expect(requests).toHaveLength(1);
});

test('does not give an aborted joined caller the shared result', async () => {
  const { cache } = fakeCache();
  let release!: (draft: AssistantModelDraft) => void;
  const slow: AssistantModelAdapter = {
    id: 'slow',
    generate: async () => new Promise<AssistantModelDraft>((resolve) => {
      release = resolve;
    }),
  };

  const first = generateAssistantSuggestion('user-5', [chat()], { adapter: slow, cache });
  await Bun.sleep(0);
  const controller = new AbortController();
  const requests: AssistantModelRequest[] = [];
  const second = generateAssistantSuggestion('user-5', [chat()], {
    adapter: adapter(['SUGGESTION: ignored'], requests),
    cache,
    signal: controller.signal,
  });
  await Bun.sleep(0);
  controller.abort();

  expect(await second).toBeNull();
  release({ content: 'SUGGESTION: Shared result', thinking: [], tools: [] });
  expect(await first).toBe('Shared result');
  expect(requests).toHaveLength(0);
});

test('does not cache when abort lands before the cache write', async () => {
  const { cache, store } = fakeCache();
  const controller = new AbortController();
  const content = {
    trim: () => {
      controller.abort();
      return 'SUGGESTION: ignored';
    },
  } as unknown as string;
  const abortedWhileParsing: AssistantModelAdapter = {
    id: 'aborted-while-parsing',
    generate: async () => ({ content, thinking: [], tools: [] }),
  };

  expect(await generateAssistantSuggestion('user-6', [chat()], {
    adapter: abortedWhileParsing,
    cache,
    signal: controller.signal,
  })).toBeNull();
  expect(store.size).toBe(0);
});

test('caches adapter errors as null but not client aborts', async () => {
  const { cache, store } = fakeCache();
  const failing: AssistantModelAdapter = {
    id: 'failing',
    generate: async () => {
      throw new Error('provider down');
    },
  };

  expect(await generateAssistantSuggestion('user-3', [chat()], { adapter: failing, cache }))
    .toBeNull();
  expect([...store.values()].some((entry) => entry.ttl === 60)).toBe(true);

  const abortedCache = fakeCache();
  const controller = new AbortController();
  controller.abort();
  const aborted: AssistantModelAdapter = {
    id: 'aborted',
    generate: async () => ({ content: 'SUGGESTION: ignored', thinking: [], tools: [] }),
  };
  expect(await generateAssistantSuggestion('user-4', [chat()], {
    adapter: aborted,
    cache: abortedCache.cache,
    signal: controller.signal,
  })).toBeNull();
  expect(abortedCache.store.size).toBe(0);
});
