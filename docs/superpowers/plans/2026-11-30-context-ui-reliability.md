# Assistant Context UI Reliability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep context usage visible, current, and stable through loading, generation, compaction, and safety lock.

**Architecture:** Add a pure fallback usage helper in the client. WebSocket `contextUsage` stays authoritative; fallback usage fills every gap. Preserve server-owned compaction metadata when a dirty local chat wins a refresh merge. Keep `ContextGauge` mounted for the whole chat and stop it from closing itself on compact.

**Tech Stack:** React 19, TypeScript, Bun test, existing `planAssistantContext` helper.

**Spec:** `docs/superpowers/specs/2026-11-30-assistant-suggestions-and-context-ui-design.md`

## Global Constraints

- No new dependency.
- No protocol or schema change.
- Do not change compaction triggers, summary text, or transcript placement.
- `contextUsage` from WebSocket still overrides fallback usage when present.
- Server-owned chat fields are `contextSummary`, `compactedThroughMessageId`, and `compactions`.

## Review Focus

- Gauge is mounted before the first WebSocket estimate arrives.
- Gauge is mounted while compacting, generating, and safety locked.
- Menu stays open after `Compact now` and shows refreshed token numbers.
- Dirty local chats keep server compaction metadata after refresh.
- Fallback usage changes when compaction fields change.

---

### Task 1: Preserve server compaction fields in dirty merge

**Files:**
- Modify: `src/lib/query/assistantMerge.ts:1-41`
- Test: `src/lib/query/assistantMerge.test.ts:1-32`

**Interfaces:**
- Consumes: `AssistantChat` from `@common`.
- Produces: exported `mergeServerCompactionFields(localChat: AssistantChat, serverChat: AssistantChat | undefined): AssistantChat`.

- [ ] **Step 1: Write failing tests**

Append to `src/lib/query/assistantMerge.test.ts`:

```ts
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
```

- [ ] **Step 2: Run tests to verify failure**

Run: `bun test src/lib/query/assistantMerge.test.ts`
Expected: FAIL because server compaction fields are not copied.

- [ ] **Step 3: Implement the helper**

In `assistantMerge.ts`, add `mergeServerCompactionFields`. Copy each server field when defined. Delete each client field when the server field is undefined. Use it inside `mergeAssistantState` whenever a dirty local chat is selected:

```ts
return mergeServerCompactionFields(localChatsById.get(serverChat.id) ?? serverChat, serverChat);
```

- [ ] **Step 4: Run tests to verify success**

Run: `bun test src/lib/query/assistantMerge.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/query/assistantMerge.ts src/lib/query/assistantMerge.test.ts docs/superpowers/specs/2026-11-30-assistant-suggestions-and-context-ui-design.md docs/superpowers/plans/2026-11-30-context-ui-reliability.md
git commit -m "fix(assistant): preserve compaction metadata in dirty merge"
```

---

### Task 2: Add fallback context usage helper

**Files:**
- Create: `src/components/assistant/contextUsage.ts`
- Test: `src/components/assistant/contextUsage.test.ts`

**Interfaces:**
- Consumes: `planAssistantContext` from `@common`, `AssistantChat`, `AssistantContextUsage`, `AssistantMessage`, `AssistantVariant`.
- Produces: exported `buildFallbackContextUsage(input: { chat?: AssistantChat; messages: readonly AssistantMessage[]; chatId: string | null; variant: AssistantVariant }): AssistantContextUsage | undefined`.

- [ ] **Step 1: Write failing tests**

Create `src/components/assistant/contextUsage.test.ts`:

```ts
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
```

- [ ] **Step 2: Run tests to verify failure**

Run: `bun test src/components/assistant/contextUsage.test.ts`
Expected: FAIL because helper does not exist.

- [ ] **Step 3: Implement the helper**

Use `planAssistantContext({ chat: chatForPlan, variant }).usage`. Build `chatForPlan` as `{ ...chat, messages: [...messages] }` when `chat` exists. Otherwise build a minimal `AssistantChat` when `chatId` is non-null or `messages.length > 0`, using `chatId ?? 'new'`, `mode: 'chat'`, `createdAt: 0`, and `updatedAt: 0`. Return `undefined` only when both `chat` is absent and there is no `chatId` or message.

- [ ] **Step 4: Run tests to verify success**

Run: `bun test src/components/assistant/contextUsage.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/assistant/contextUsage.ts src/components/assistant/contextUsage.test.ts
git commit -m "test(assistant): cover fallback context usage"
```

---

### Task 3: Keep gauge and menu mounted

**Files:**
- Modify: `src/components/assistant/AssistantInput.tsx:1-18`, `src/components/assistant/AssistantInput.tsx:235-241`, `src/components/assistant/AssistantInput.tsx:1353-1400`
- Modify: `src/components/assistant/AssistantComposer.tsx:81-105`, `src/components/assistant/AssistantComposer.tsx:133-157`, `src/components/assistant/AssistantComposer.tsx:477-483`
- Modify: `src/components/assistant/ContextGauge.tsx:69-79`
- Modify: `docs/superpowers/plans/2026-11-30-context-ui-reliability.md`

**Interfaces:**
- Consumes: `buildFallbackContextUsage` from Task 2 and existing `ContextGauge`.
- Produces: `AssistantComposerProps.contextGaugeDisabled?: boolean`.

- [ ] **Step 1: Write a failing static check**

Run: `grep -n "!isCompacting && !isGenerating && contextUsage" src/components/assistant/AssistantComposer.tsx`
Expected: match found. This is the current unmount condition.

- [ ] **Step 2: Wire fallback usage**

In `AssistantInput.tsx`:

1. Add `useMemo` to the React import.
2. Import `buildFallbackContextUsage` from `./contextUsage`.
3. After `activeChat` is defined, add:

```ts
const fallbackContextUsage = useMemo(
  () => buildFallbackContextUsage({
    chat: activeChat,
    messages,
    chatId: state.activeChatId,
    variant,
  }),
  [activeChat, messages, state.activeChatId, variant],
);
const displayedContextUsage = contextUsage ?? fallbackContextUsage;
```

4. Pass `contextUsage={displayedContextUsage}` to `AssistantComposer`.
5. Change `showContextGauge={isChat}` to `showContextGauge={isChatView}` so the gauge stays visible when a selected chat has not loaded messages yet.
6. Add `contextGaugeDisabled={safetyLocked || isGenerating || isCompacting}`.

- [ ] **Step 3: Render gauge in the safety-locked branch**

Import `ContextGauge` in `AssistantInput.tsx`. Inside the `safetyLocked` block, render:

```tsx
{isChatView && (
  <ContextGauge
    usage={displayedContextUsage}
    onCompact={handleCompactContext}
    disabled
  />
)}
```

Keep the existing safety lock heading, text, buttons, disclaimer, and confirm dialog unchanged.

- [ ] **Step 4: Mount the gauge continuously**

In `AssistantComposer.tsx`:

1. Add `contextGaugeDisabled = false` to props and destructure it.
2. Replace the gauge mount condition with:

```tsx
{showContextGauge && onCompact && (
  <ContextGauge
    usage={contextUsage}
    onCompact={onCompact}
    disabled={isCompacting || isGenerating || contextGaugeDisabled}
  />
)}
```

- [ ] **Step 5: Keep details menu open on compact**

In `ContextGauge.tsx`, change the `Compact now` handler from:

```tsx
onClick={() => {
  onCompact();
  setOpen(false);
}}
```

to:

```tsx
onClick={onCompact}
```

- [ ] **Step 6: Verify the static condition is gone**

Run: `grep -n "!isCompacting && !isGenerating && contextUsage" src/components/assistant/AssistantComposer.tsx`
Expected: no match.

- [ ] **Step 7: Run focused verification**

Run: `bun test src/lib/query/assistantMerge.test.ts src/components/assistant/contextUsage.test.ts`
Expected: PASS.

Run: `npm run test:typecheck`
Expected: PASS.

Run: `npm run lint -- src/components/assistant/AssistantInput.tsx src/components/assistant/AssistantComposer.tsx src/components/assistant/ContextGauge.tsx src/components/assistant/contextUsage.ts src/lib/query/assistantMerge.ts`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/components/assistant/AssistantInput.tsx src/components/assistant/AssistantComposer.tsx src/components/assistant/ContextGauge.tsx docs/superpowers/plans/2026-11-30-context-ui-reliability.md
git commit -m "fix(assistant): keep context gauge stable"
```

---

### Task 4: Full client verification

**Files:** none.

- [ ] **Step 1: Run all client tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 2: Run client typecheck and lint**

Run: `npm run test:typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 3: Confirm working tree**

Run: `git status --short`
Expected: no uncommitted product or plan changes from this plan.
