# Assistant Cache Pricing Pass-Through Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bill assistant input credits at provider cache rates: 0.05x for Gemini 4 cached reads, 1.25x for Gemini 4 uncached input from 2027-01-12, and 0.1x for Gemini 3.5 Flash-Lite cached reads.

**Architecture:** Extend usage with an optional cached-token count, resolve cache multipliers by model and UTC date, and split each input token into cached-read or uncached-write cost. The Gemini adapter parses `total_cached_tokens`; stream settlement, query author, and automations accumulate it.

**Tech Stack:** TypeScript, Bun test, Gemini Interactions API.

**Spec:** `docs/superpowers/specs/2026-12-12-assistant-cache-passthrough-design.md`

## Global Constraints

- Gemini 4 cached-read multiplier: `0.05`.
- Gemini 4 cache-write multiplier: `1.0` before `2027-01-12T00:00:00Z`, `1.25` on or after.
- Gemini 3.5 Flash-Lite cached-read multiplier: `0.1`; write multiplier stays `1.0`.
- Output pricing and `USD_PER_CREDIT` do not change.
- `total_input_tokens` includes cached tokens. `cachedInputTokens` must be clamped to `0..inputTokens`.
- The provider has no write-token count. Uncached input is `inputTokens - cachedInputTokens`.
- Preserve the Carbon introductory window behavior.
- Run tests with Bun from the repo root. Run server typecheck and lint from `server/`.

## Review Focus

- Cached tokens larger than total input must clamp, never produce negative uncached cost.
- A missing `total_cached_tokens` must behave as zero cached tokens, not a parse error.
- The surcharge starts exactly at `2027-01-12T00:00:00.000Z`; one millisecond earlier uses `1.0`.
- Cached tokens must accumulate across retries, tool rounds, and continuation rounds, not overwrite.
- Flash-Lite must use its own `0.1` cache-read multiplier instead of the Gemini 4 `0.05`.

---

### Task 1: Cache-aware credit pricing

**Files:**
- Modify: `common/utils/assistantPricing.ts`
- Test: `common/utils/assistantPricing.test.ts`

**Interfaces:**
- Consumes: existing `AssistantModelId`, `AssistantModelPricing`, `resolveAssistantModelPricing`.
- Produces:
  - `AssistantUsageTokens` gains `cachedInputTokens?: number`.
  - `AssistantCachePricing = { cachedInputMultiplier: number; cacheWriteMultiplier: number }`.
  - `ASSISTANT_CACHE_PRICING: Record<AssistantModelId, AssistantCachePricing>`.
  - `GEMINI_4_CACHE_WRITE_SURCHARGE_STARTS_AT: Date`.
  - `resolveAssistantCachePricing(model: AssistantModelId, now?: Date): AssistantCachePricing`.
  - `estimateAssistantUsageUsd` and `estimateAssistantUsageCredits` accept cached tokens.

- [ ] **Step 1: Write the failing tests**

Add imports for `ASSISTANT_CACHE_PRICING`, `GEMINI_4_CACHE_WRITE_SURCHARGE_STARTS_AT`, and `resolveAssistantCachePricing`. Add tests:

```ts
const surchargeStart = new Date('2027-01-12T00:00:00.000Z');
const justBeforeSurcharge = new Date('2027-01-11T23:59:59.999Z');

it('keeps cache multipliers per model', () => {
  expect(ASSISTANT_CACHE_PRICING['gemini-4-neon']).toEqual({
    cachedInputMultiplier: 0.05,
    cacheWriteMultiplier: 1.25,
  });
  expect(ASSISTANT_CACHE_PRICING['gemini-3.5-flash-lite']).toEqual({
    cachedInputMultiplier: 0.1,
    cacheWriteMultiplier: 1,
  });
});

it('applies the Gemini 4 write surcharge at the exact UTC boundary', () => {
  expect(GEMINI_4_CACHE_WRITE_SURCHARGE_STARTS_AT.toISOString()).toBe('2027-01-12T00:00:00.000Z');
  expect(resolveAssistantCachePricing('gemini-4-neon', justBeforeSurcharge)).toEqual({
    cachedInputMultiplier: 0.05,
    cacheWriteMultiplier: 1,
  });
  expect(resolveAssistantCachePricing('gemini-4-neon', surchargeStart)).toEqual({
    cachedInputMultiplier: 0.05,
    cacheWriteMultiplier: 1.25,
  });
  expect(resolveAssistantCachePricing('gemini-3.5-flash-lite', surchargeStart)).toEqual({
    cachedInputMultiplier: 0.1,
    cacheWriteMultiplier: 1,
  });
});

it('bills cached reads at the model cache rate', () => {
  const cachedNeon = { inputTokens: 1_000_000, cachedInputTokens: 1_000_000, outputTokens: 0 };
  expect(estimateAssistantUsageUsd('gemini-4-neon', cachedNeon, justBeforeSurcharge)).toBeCloseTo(0.15, 10);
  expect(estimateAssistantUsageUsd('gemini-3.5-flash-lite', cachedNeon, justBeforeSurcharge)).toBeCloseTo(0.03, 10);
});

it('bills uncached input at the write rate and cached input at the read rate', () => {
  const mixed = { inputTokens: 1_000_000, cachedInputTokens: 400_000, outputTokens: 0 };
  expect(estimateAssistantUsageUsd('gemini-4-neon', mixed, justBeforeSurcharge)).toBeCloseTo(1.86, 10);
  expect(estimateAssistantUsageUsd('gemini-4-neon', mixed, surchargeStart)).toBeCloseTo(2.31, 10);
});

it('clamps cached tokens to total input', () => {
  expect(estimateAssistantUsageUsd(
    'gemini-4-neon',
    { inputTokens: 1_000_000, cachedInputTokens: 2_000_000, outputTokens: 0 },
    justBeforeSurcharge,
  )).toBeCloseTo(0.15, 10);
});

it('treats missing cached tokens as zero cached tokens', () => {
  expect(estimateAssistantUsageUsd(
    'gemini-4-neon',
    { inputTokens: 1_000_000, outputTokens: 0 },
    justBeforeSurcharge,
  )).toBeCloseTo(3, 10);
  expect(estimateAssistantUsageUsd(
    'gemini-4-neon',
    { inputTokens: 1_000_000, outputTokens: 0 },
    surchargeStart,
  )).toBeCloseTo(3.75, 10);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test common/utils/assistantPricing.test.ts`
Expected: FAIL because the cache exports and cached usage field do not exist.

- [ ] **Step 3: Implement cache pricing**

In `common/utils/assistantPricing.ts`:

- Add the optional `cachedInputTokens` field to `AssistantUsageTokens`.
- Add `AssistantCachePricing`.
- Add `GEMINI_4_CACHE_WRITE_SURCHARGE_STARTS_AT = new Date('2027-01-12T00:00:00.000Z')`.
- Add `ASSISTANT_CACHE_PRICING` with `0.05/1.25` for all Gemini 4 models and `0.1/1` for `gemini-3.5-flash-lite`.
- Implement `resolveAssistantCachePricing`, returning write multiplier `1` for Gemini 4 before the start date.
- In `estimateAssistantUsageUsd`, clamp `cachedInputTokens` to `0..inputTokens`, compute `uncached = input - cached`, and use:

```ts
return (
  (uncached * cache.cacheWriteMultiplier + cached * cache.cachedInputMultiplier)
    * pricing.inputUsdPerMillionTokens
  + output * pricing.outputUsdPerMillionTokens
) / 1_000_000;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test common/utils/assistantPricing.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add common/utils/assistantPricing.ts common/utils/assistantPricing.test.ts docs/superpowers/specs/2026-12-12-assistant-cache-passthrough-design.md docs/superpowers/plans/2026-12-12-assistant-cache-passthrough.md
git commit -m "feat(assistant): price cached input at provider cache rates"
```

---

### Task 2: Parse cached tokens from Gemini usage

**Files:**
- Modify: `server/src/lib/geminiAdapter.ts`
- Test: `server/src/lib/geminiAdapter.test.ts`

**Interfaces:**
- Consumes: `AssistantUsageTokens.cachedInputTokens` from Task 1.
- Produces:
  - `GeminiUsage.total_cached_tokens?: number`.
  - `toAssistantUsage(usage: GeminiUsage | undefined, inputText: string, outputText: string): AssistantUsageTokens`.
  - Adapter drafts include `usage.cachedInputTokens` when the provider reports it.

- [ ] **Step 1: Write the failing tests**

Import `toAssistantUsage` and `planAssistantContext` is not needed. Add:

```ts
it('maps cached tokens into assistant usage', async () => {
  expect(toAssistantUsage(
    {
      total_input_tokens: 100,
      total_output_tokens: 10,
      total_thought_tokens: 5,
      total_cached_tokens: 80,
    },
    'fallback input',
    'fallback output',
  )).toEqual({ inputTokens: 100, cachedInputTokens: 80, outputTokens: 15 });

  expect(toAssistantUsage(
    { total_input_tokens: 10, total_output_tokens: 0, total_cached_tokens: 50 },
    'fallback input',
    'fallback output',
  ).cachedInputTokens).toBe(10);

  expect(toAssistantUsage(undefined, 'a'.repeat(400), 'b'.repeat(400))).toEqual({
    inputTokens: 100,
    outputTokens: 100,
  });
});
```

Extend the existing CRLF usage test frame with `total_cached_tokens: 5` and assert `result.usage?.total_cached_tokens` is `5`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test server/src/lib/geminiAdapter.test.ts`
Expected: FAIL because `toAssistantUsage` and `total_cached_tokens` handling do not exist.

- [ ] **Step 3: Implement usage mapping**

In `server/src/lib/geminiAdapter.ts`:

- Add `total_cached_tokens?: number` to `GeminiUsage`.
- Add `toAssistantUsage` with the exact signature above. It uses reported input/output/thought tokens when finite, otherwise `estimateTokens`; includes `cachedInputTokens` only when the reported cached count is finite, clamped to `0..inputTokens`.
- Replace the inline `resolvedUsage` construction in `requestGemini` with `toAssistantUsage(usage, inputText, outputText)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test server/src/lib/geminiAdapter.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/lib/geminiAdapter.ts server/src/lib/geminiAdapter.test.ts
git commit -m "feat(assistant): read cached token usage from Gemini"
```

---

### Task 3: Carry cached tokens through settlement and background usage

**Files:**
- Modify: `server/src/api/websocket.ts`
- Modify: `server/src/lib/queryAuthor.ts`
- Modify: `server/src/lib/assistantAutomationRunner.ts`
- Test: `server/src/api/websocket.test.ts`
- Test: `server/src/lib/queryAuthor.test.ts`

**Interfaces:**
- Consumes: `AssistantUsageTokens.cachedInputTokens`, cache-aware `estimateAssistantUsageCredits`.
- Produces: accumulated cached input in WebSocket settlement, query author results, and automation settlement.

- [ ] **Step 1: Write the failing tests**

In `server/src/lib/queryAuthor.test.ts`, update the `sums provider usage across retries` fixtures:

```ts
{ content: response('SELECT * FROM temperature'), usage: { inputTokens: 100, cachedInputTokens: 60, outputTokens: 20 } },
{ content: response('SELECT * FROM temperature'), usage: { inputTokens: 120, cachedInputTokens: 80, outputTokens: 30 } },
```

Change the expectation to:

```ts
expect(result.usage).toEqual({ inputTokens: 220, cachedInputTokens: 140, outputTokens: 50 });
```

In `server/src/api/websocket.test.ts`, add a continuation-round settlement test:

```ts
it('accumulates cached input across rounds and settles at the cache read rate', async () => {
  nextDraft = (_request, round) => (
    round === 0
      ? {
          ...toolDraft('call-cache'),
          usage: { inputTokens: 1_000, cachedInputTokens: 1_000, outputTokens: 0 },
        }
      : {
          ...plainDraft('Done.'),
          usage: { inputTokens: 1_000, cachedInputTokens: 1_000, outputTokens: 0 },
        }
  );
  toolExecutor = async (_name, _input, toolId) => ({
    toolId,
    name: 'devices.list',
    status: 'ok',
    summary: 'Found 0 devices',
    data: { devices: [] },
  });
  assistantState = preferencesState('never-ask');
  const ws = await authedSocket();

  assistantWebSocket.message!(ws, JSON.stringify({
    type: 'stream',
    requestId: 'req-cached-continuation',
    prompt: 'check twice',
    mode: 'task',
  }));
  await waitFor(() => messagesOf('done').length === 1);

  expect(settlements).toHaveLength(1);
  // 2,000 cached hydrogen tokens at $1.50/M * 0.05, one credit per $0.005.
  expect(settlements[0]!.cost).toBeCloseTo(0.03, 6);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test server/src/lib/queryAuthor.test.ts server/src/api/websocket.test.ts`
Expected: query author expectation fails because cached tokens are dropped; WebSocket cost is 20x too high.

- [ ] **Step 3: Accumulate cached tokens**

- `server/src/api/websocket.ts`: add `cachedInputTokens: 0` to `allUsage`; add `allUsage.cachedInputTokens += usage.cachedInputTokens ?? 0` beside input/output accumulation; pass `cachedInputTokens: allUsage.cachedInputTokens` in `settleCredits`.
- `server/src/lib/queryAuthor.ts`: add `cachedInputTokens: 0` to `totalUsage`; accumulate `Math.max(0, draftUsage.cachedInputTokens ?? 0)`.
- `server/src/lib/assistantAutomationRunner.ts`: add a `cachedInputTokens` counter; accumulate it beside `inputTokens` and `outputTokens` for every draft and retry; pass it in the settlement usage object.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test server/src/lib/queryAuthor.test.ts server/src/api/websocket.test.ts server/src/lib/assistantAutomationRunner.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/api/websocket.ts server/src/api/websocket.test.ts server/src/lib/queryAuthor.ts server/src/lib/queryAuthor.test.ts server/src/lib/assistantAutomationRunner.ts
git commit -m "feat(assistant): settle cached input usage"
```

---

### Task 4: Full verification

**Files:** none.

**Interfaces:**
- Consumes: all prior tasks.
- Produces: verified branch.

- [ ] **Step 1: Run the full test suite**

Run: `bun test`
Expected: PASS.

- [ ] **Step 2: Run client typecheck and lint**

Run: `npm run test:typecheck`
Expected: PASS.

Run: `npm run lint`
Expected: PASS.

- [ ] **Step 3: Run server typecheck and lint**

Run: `cd server && bun run typecheck`
Expected: PASS.

Run: `cd server && bun run lint`
Expected: PASS.

- [ ] **Step 4: Report**

Report the exact commands run and their results. Do not commit for this task unless a verification failed and required a fix.
