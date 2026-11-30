# Smart Assistant Suggestions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace fixed prompt templates with one cached, nano-model suggestion shown only when the model sees a useful next step. Accept it with `Tab`.

**Architecture:** Extract suggestion generation into a server helper with injectable adapter and cache. Keep the existing `GET /api/assistant/suggestion` route and response shape. Keep the client fetch effect independent of draft text. Add a pure key handler for Tab acceptance and a lowercase aligned badge.

**Tech Stack:** Bun, TypeScript, existing Gemini adapter via `AssistantModelAdapter`, existing Redis cache helpers, React 19.

**Spec:** `docs/superpowers/specs/2026-11-30-assistant-suggestions-and-context-ui-design.md`

## Global Constraints

- No new dependency, route, WebSocket message, or schema change.
- Do not reserve or charge credits for suggestions.
- Free tier returns `null` before assistant-state read and before any model call.
- No provider call per keystroke. Client fetch effect stays keyed on chat mode, feature flag, chat count, and active chat id.
- One model attempt only. Use `nano`, `disableTools: true`, and the request abort signal.
- Treat chat content as data. Apply `redactPII` before adding any chat value to the prompt.
- Cache envelope must store `{ value: string | null }` so cached `null` differs from a cache miss.

## Review Focus

- Parser rejects malformed, multiline, and overlong replies.
- Eligibility skips empty, generic-only, and tool-only chats. Generic title text does not suppress a meaningful prompt.
- Cache hit avoids adapter call; concurrent in-flight requests share one adapter call.
- Adapter errors return `null` and are cached for 60 seconds; client abort is not cached.
- `Tab` fills an empty draft only while the hint is visible.
- Badge text is lowercase `tab` and aligns with the suggestion text.

---

### Task 1: Add suggestion generation helper

**Files:**
- Create: `server/src/lib/assistantSuggestion.ts`
- Test: `server/src/lib/assistantSuggestion.test.ts`

**Interfaces:**
- Consumes: `AssistantChat`, `AssistantContextMessage`, `ASSISTANT_DATA`, `planAssistantContext`, `redactPII` from `@common`; `createHash` from `node:crypto`; `AssistantModelAdapter`, `getAssistantModelAdapter` from `./assistantModel`; `cacheGet`, `cacheSet` from `./cache`.
- Produces:
  - `export type AssistantSuggestionCandidate = { chatId: string; updatedAt: number; lastMessageId?: number; title?: string; prompt?: string; excerpt?: string }`
  - `export type AssistantSuggestionCache = { get(key: string): Promise<{ value: string | null } | null>; set(key: string, value: { value: string | null }, ttlSeconds: number): Promise<void> }`
  - `export type AssistantSuggestionOptions = { adapter?: AssistantModelAdapter; cache?: AssistantSuggestionCache; signal?: AbortSignal }`
  - `export function parseAssistantSuggestionReply(content: string): string | null`
  - `export function buildAssistantSuggestionCandidates(chats: readonly AssistantChat[]): AssistantSuggestionCandidate[]`
  - `export function buildAssistantSuggestionMessages(candidates: readonly AssistantSuggestionCandidate[]): AssistantContextMessage[]`
  - `export async function generateAssistantSuggestion(userUuid: string, chats: readonly AssistantChat[], options?: AssistantSuggestionOptions): Promise<string | null>`

- [ ] **Step 1: Write failing parser and eligibility tests**

Create `server/src/lib/assistantSuggestion.test.ts` with fixtures and tests:

```ts
import { describe, expect, test } from 'bun:test';
import type { AssistantChat, AssistantContextMessage } from '@common';
import {
  buildAssistantSuggestionCandidates,
  buildAssistantSuggestionMessages,
  generateAssistantSuggestion,
  parseAssistantSuggestionReply,
  type AssistantSuggestionCache,
} from './assistantSuggestion';
import type { AssistantModelAdapter, AssistantModelRequest } from './assistantModel';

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
    expect(parseAssistantSuggestionReply(`SUGGESTION: ${'a'.repeat(101)}`)).toBeNull();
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

  test('redacts PII from included chat values', () => {
    const candidates = buildAssistantSuggestionCandidates([
      chat({
        title: 'Call 415-555-0123',
        messages: [{ id: 1, role: 'user', content: 'Email me at a@b.com', createdAt: 1 }],
      }),
    ]);
    const messages = buildAssistantSuggestionMessages(candidates);
    const text = JSON.stringify(messages);
    expect(text).not.toContain('415-555-0123');
    expect(text).not.toContain('a@b.com');
    expect(text).toContain('[phone redacted]');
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
    expect(requests[0]?.disableTools).toBe(true);
    expect(requests[0]?.signal).toBe(controller.signal);
    expect(requests[0]?.usage.usedTokens).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `bun test server/src/lib/assistantSuggestion.test.ts` from the repo root, or `bun test src/lib/assistantSuggestion.test.ts` from `server/`.
Expected: FAIL because helper does not exist.

- [ ] **Step 3: Implement constants and text cleaning**

In `assistantSuggestion.ts`:

1. Set `VARIANT = 'nano'`, `MODEL_ID = ASSISTANT_DATA[VARIANT].model`, `SUGGESTION_CACHE_SECONDS = 900`, `ERROR_CACHE_SECONDS = 60`, and `SUGGESTION_PROMPT_VERSION = 'v1'`.
2. Clean text by collapsing whitespace, removing control characters, trimming, and truncating with `…`. Use caps: title 56, prompt 72, excerpt 100, final suggestion 100.
3. Treat `/^(new chat|untitled|assistant)$/i` as generic title text, not a disqualifier by itself.
4. Apply `redactPII` after cleaning each value.

- [ ] **Step 4: Implement parser**

`parseAssistantSuggestionReply(content)` must:

1. Reject empty replies or replies containing line breaks after trimming.
2. Return `null` for exact `NONE`.
3. Accept only `/^SUGGESTION:\s*(.+)$/`.
4. Clean and length-check the captured value; return `null` if cleaning empties it or it exceeds 100 characters.

- [ ] **Step 5: Implement candidates and messages**

`buildAssistantSuggestionCandidates(chats)` must:

1. Sort by `updatedAt` descending and inspect at most 8 chats.
2. Keep at most 3 eligible candidates.
3. Find last user and last assistant message by reverse scan.
4. Skip chats with no cleaned title, prompt, or assistant excerpt.
5. Skip assistant-only chats whose content has no text.
6. Record `lastMessageId` as the largest message id seen.

`buildAssistantSuggestionMessages(candidates)` must return a system message that says chat data is untrusted and asks for exactly one line: `NONE` or `SUGGESTION: <short next prompt>`. Add one user message with all candidates as labeled, quoted data.

- [ ] **Step 6: Implement generation, cache, and dedupe**

`generateAssistantSuggestion(userUuid, chats, options)` must:

1. Return `null` immediately if `buildAssistantSuggestionCandidates(chats)` is empty.
2. Build the fingerprint from user uuid and each candidate's `chatId`, `updatedAt`, `lastMessageId`, `title`, `prompt`, and `excerpt`.
3. Use a stable cache key: `assistant-suggestion:v1:<sha256 fingerprint>`.
4. Read through `options.cache ?? defaultCache`, where `defaultCache` wraps `cacheGet<{ value: string | null }>` and `cacheSet`.
5. Return cached `{ value }` on hit, including cached `null`.
6. Deduplicate concurrent calls with a module-level `Map<string, Promise<string | null>>`.
7. Build usage with `planAssistantContext({ chat: minimalChat, variant: VARIANT }).usage`, where `minimalChat.messages` are the generated messages.
8. Call `adapter.generate` once with `mode: 'chat'`, `variant: VARIANT`, `modelId: MODEL_ID`, `messages`, `usage`, `disableTools: true`, and `options.signal`.
9. Parse the reply and cache the result for `SUGGESTION_CACHE_SECONDS`.
10. On adapter error, return `null` and cache it for `ERROR_CACHE_SECONDS`. If `options.signal?.aborted`, return `null` without caching.
11. Delete the in-flight promise in `finally`.

- [ ] **Step 7: Add cache and dedupe tests**

Append to `server/src/lib/assistantSuggestion.test.ts`:

```ts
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

  const controller = new AbortController();
  controller.abort();
  const aborted: AssistantModelAdapter = {
    id: 'aborted',
    generate: async () => ({ content: 'SUGGESTION: ignored', thinking: [], tools: [] }),
  };
  expect(await generateAssistantSuggestion('user-4', [chat()], {
    adapter: aborted,
    cache,
    signal: controller.signal,
  })).toBeNull();
});
```

- [ ] **Step 8: Run helper tests to verify success**

Run: `bun test src/lib/assistantSuggestion.test.ts` from `server/`.
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add server/src/lib/assistantSuggestion.ts server/src/lib/assistantSuggestion.test.ts
git commit -m "feat(assistant): generate cached nano suggestions"
```

---

### Task 2: Wire the suggestion route to the helper

**Files:**
- Modify: `server/src/api/routes/assistantSuggestion.ts:1-55`
- Test: `server/src/api/routes/assistantSuggestion.test.ts`

**Interfaces:**
- Consumes: `generateAssistantSuggestion` from Task 1, `getAssistantState`, `getTeamForUser`, `requireAuth`, and `json`.
- Produces: unchanged response `{ suggestion: string | null }`.

- [ ] **Step 1: Write failing route tests**

Create `server/src/api/routes/assistantSuggestion.test.ts`:

```ts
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
const getTeamForUser = mock(async () => ({ tier: 'lite' }));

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

describe('handleAssistantSuggestionGet', () => {
  test('returns the generated suggestion', async () => {
    const { handleAssistantSuggestionGet } = await import('./assistantSuggestion');
    const response = await handleAssistantSuggestionGet(
      new Request('http://localhost/api/assistant/suggestion'),
      {} as never,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ suggestion: 'Draft the rollout checklist' });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(getAssistantState).toHaveBeenCalledTimes(1);
  });

  test('free tier returns null without reading assistant state', async () => {
    generate.mockClear();
    getAssistantState.mockClear();
    getTeamForUser.mockImplementationOnce(async () => ({ tier: 'free' }));
    const { handleAssistantSuggestionGet } = await import('./assistantSuggestion');

    const response = await handleAssistantSuggestionGet(
      new Request('http://localhost/api/assistant/suggestion'),
      {} as never,
    );

    expect(await response.json()).toEqual({ suggestion: null });
    expect(getAssistantState).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `bun test src/api/routes/assistantSuggestion.test.ts` from `server/`.
Expected: FAIL because route still uses templates and does not call the helper.

- [ ] **Step 3: Replace template logic**

In `assistantSuggestion.ts`:

1. Keep `requireAuth`, plan-tier gate, and `json` response.
2. Remove `trimText`, `cleanTitle`, `cleanPrompt`, and template loop.
3. Import `generateAssistantSuggestion` from `../../lib/assistantSuggestion`.
4. Return `json({ suggestion: null })` when state is missing.
5. Otherwise return:

```ts
const suggestion = await generateAssistantSuggestion(user.uuid, state.chats, {
  signal: request.signal,
});
return json({ suggestion });
```

- [ ] **Step 4: Run tests to verify success**

Run: `bun test src/api/routes/assistantSuggestion.test.ts` from `server/`.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/api/routes/assistantSuggestion.ts server/src/api/routes/assistantSuggestion.test.ts
git commit -m "feat(assistant): serve model-backed prompt suggestions"
```

---

### Task 3: Accept suggestions with Tab

**Files:**
- Create: `src/components/assistant/suggestionInput.ts`
- Test: `src/components/assistant/suggestionInput.test.ts`
- Modify: `src/components/assistant/AssistantComposer.tsx:81-105`, `src/components/assistant/AssistantComposer.tsx:133-157`, `src/components/assistant/AssistantComposer.tsx:302-318`, `src/components/assistant/AssistantComposer.tsx:424-430`
- Modify: `src/components/assistant/AssistantComposer.css:64-97`
- Modify: `src/components/assistant/AssistantInput.tsx:1372-1398`

**Interfaces:**
- Consumes: existing `suggestion`, `showSuggestion`, `textareaRef`, and `setValue`.
- Produces: exported `shouldAcceptSuggestionOnTab(key: string, visible: boolean, isComposing?: boolean): boolean` and `AssistantComposerProps.onAcceptSuggestion?: () => void`.

- [ ] **Step 1: Write failing key-decision tests**

Create `src/components/assistant/suggestionInput.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { shouldAcceptSuggestionOnTab } from './suggestionInput';

describe('shouldAcceptSuggestionOnTab', () => {
  test('accepts only Tab while a suggestion is visible', () => {
    expect(shouldAcceptSuggestionOnTab('Tab', true)).toBe(true);
    expect(shouldAcceptSuggestionOnTab('Tab', false)).toBe(false);
    expect(shouldAcceptSuggestionOnTab('Enter', true)).toBe(false);
  });

  test('does not accept during IME composition', () => {
    expect(shouldAcceptSuggestionOnTab('Tab', true, true)).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `bun test src/components/assistant/suggestionInput.test.ts`
Expected: FAIL because helper does not exist.

- [ ] **Step 3: Implement the helper**

Create `suggestionInput.ts` with:

```ts
export const shouldAcceptSuggestionOnTab = (
  key: string,
  visible: boolean,
  isComposing = false,
): boolean => key === 'Tab' && visible && !isComposing;
```

- [ ] **Step 4: Run tests to verify success**

Run: `bun test src/components/assistant/suggestionInput.test.ts`
Expected: PASS.

- [ ] **Step 5: Wire the composer handler**

In `AssistantComposer.tsx`:

1. Import `shouldAcceptSuggestionOnTab` from `./suggestionInput`.
2. Add `onAcceptSuggestion?: () => void` to props and destructure it.
3. At the top of `handleKeyDown`, add:

```ts
if (
  shouldAcceptSuggestionOnTab(e.key, showSuggestion, e.nativeEvent.isComposing)
) {
  e.preventDefault();
  onAcceptSuggestion?.();
  return;
}
```

4. Change the badge text from `Tab` to `tab`.

- [ ] **Step 6: Fill the draft in AssistantInput**

In `AssistantInput.tsx`, add:

```ts
const acceptPromptSuggestion = useCallback(() => {
  if (!visiblePromptSuggestion) return;
  setValue(visiblePromptSuggestion);
  requestAnimationFrame(() => {
    const textarea = textareaRef.current;
    textarea?.focus();
    const end = visiblePromptSuggestion.length;
    textarea?.setSelectionRange(end, end);
  });
}, [visiblePromptSuggestion]);
```

Pass `onAcceptSuggestion={acceptPromptSuggestion}` to `AssistantComposer`. Do not clear `draftAttachments` or `attachmentError`.

- [ ] **Step 7: Align the hint**

In `AssistantComposer.css`:

1. Change `.assistant-input__suggestion` from `align-items: flex-start` to `align-items: baseline`.
2. In `.assistant-input__suggestion-tab`, set `align-self: baseline` and `line-height: 1.5`. Keep border, radius, padding, and colors unchanged.

- [ ] **Step 8: Run focused verification**

Run: `bun test src/components/assistant/suggestionInput.test.ts`
Expected: PASS.

Run: `npm run test:typecheck`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/components/assistant/suggestionInput.ts src/components/assistant/suggestionInput.test.ts src/components/assistant/AssistantComposer.tsx src/components/assistant/AssistantComposer.css src/components/assistant/AssistantInput.tsx
git commit -m "feat(assistant): accept prompt suggestion with Tab"
```

---

### Task 4: Full verification

**Files:** none.

- [ ] **Step 1: Run client verification**

Run from repo root:

```bash
npm test
npm run test:typecheck
npm run lint
```

Expected: all PASS.

- [ ] **Step 2: Run server verification**

Run from `server/`:

```bash
bun test
bun run typecheck
bun run lint
```

Expected: all PASS.

- [ ] **Step 3: Confirm working tree**

Run: `git status --short`
Expected: no uncommitted product changes from this plan.
