# Assistant cache pricing pass-through design

Date: 2026-12-12
Status: approved

## Intent

Bill assistant usage credits at the provider's cache rates. Cached reads get the
published discount, and uncached input gets the cache-write surcharge after it
starts on 2027-01-12. Output rates do not change.

Today every input token is billed at 1.0x list price, even when the provider
charges 0.05x for a cached read. That leaves margin on cache hits and a loss on
paid cache writes. Pass-through makes credits track provider cost.

## Goals

- Gemini 4 cached reads: 0.05x base input.
- Gemini 4 uncached input: 1.0x before `2027-01-12T00:00:00Z`, 1.25x on or after.
- `gemini-3.5-flash-lite` cached reads: 0.1x base input ($0.03 vs $0.30). Its
  uncached input stays 1.0x.
- Keep the existing Carbon introductory window behavior.
- Use actual provider usage whenever it is reported.

## Non-goals

- Raising user-facing list prices or changing `USD_PER_CREDIT`.
- Disabling cache writes per request type. That is a separate optimization.
- Charging the provider's explicit-cache storage fee. We use implicit caching.

## Constraints

- The Interactions API reports `total_input_tokens` (includes cached tokens) and
  `total_cached_tokens` (cached reads). It has no write-token count.
- Uncached tokens are therefore `total_input_tokens - total_cached_tokens`, the
  closest available upper bound on writes. The provider's trailing 2,050-token
  recompute window may be counted as written even when it is not.
- `total_cached_tokens` can be absent or zero on older models and cold requests.
- Historical usage records are not repriced.

## Approaches considered

1. Pass provider cache rates through to credits. **Picked.**
2. Absorb the cost change and keep flat input pricing. Rejected because the
   product sells credits at provider list cost, so cache writes become a loss.
3. Turn cache writes off for low-reuse paths. Rejected for now; it changes
   provider behavior and belongs in a later optimization.

## Design

Add optional `cachedInputTokens` to `AssistantUsageTokens`. Keep `inputTokens`
as the total input count.

`assistantPricing.ts` clamps cached tokens to the input total, then computes:

```
uncached = input - cached
inputCost = uncached * cacheWriteMultiplier + cached * cacheReadMultiplier
```

The multipliers resolve by model and date:

| Model | Cache read | Cache write before 2027-01-12 | Cache write after |
| --- | --- | --- | --- |
| `gemini-3.5-flash-lite` | 0.1x | 1.0x | 1.0x |
| `gemini-4-hydrogen` | 0.05x | 1.0x | 1.25x |
| `gemini-4-neon` | 0.05x | 1.0x | 1.25x |
| `gemini-4-carbon` | 0.05x | 1.0x | 1.25x |

Multipliers apply to the resolved base input rate, so Carbon intro pricing
scales with it.

The Gemini adapter reads `total_cached_tokens` into `cachedInputTokens`.
WebSocket settlement, query author totals, and automation totals accumulate it
alongside input and output tokens.

Reserves run before the provider call and pass no cached count, so they reserve
at the write rate. Settlement uses reported usage and returns the lower actual
cost. The live stream footer stays at the conservative estimate until the final
server `creditCost` replaces it.

## Tests

- Cached reads bill at 5% on Gemini 4 and 10% on flash-lite.
- Uncached Gemini 4 input bills at 1.0x before the start date and 1.25x on and
  after it.
- The date check uses the exact UTC boundary.
- Cached counts above total input are clamped.
- Adapter parsing preserves `total_cached_tokens`.
- Usage totals and settlement carry cached tokens through.
