# Assistant prompt suggestions and context UI reliability

Date: 2026-11-30

## Intent and why

Two assistant problems need fixing together because they both affect the composer.

First, prompt suggestions are inert. The hint says `Tab`, but Tab moves focus instead of accepting the suggestion. The badge sits above the text line, and its label is title case. Existing suggestions also come from fixed templates, so they are often irrelevant. The user wants a light AI-generated suggestion only when there is a real next step, without an AI call on every request or keystroke.

Second, context usage is unreliable. The gauge disappears while compacting, generating, or before the WebSocket estimate arrives. The details menu closes on compaction and does not show updated tokens. After compaction, dirty client state can overwrite refreshed server data, so the transcript divider and context numbers stay stale.

## Goals

- Tab accepts the visible prompt suggestion when the draft is empty.
- The `tab` badge is lowercase and vertically aligned with the suggestion text.
- Suggestions come from a nano-model call only when recent chat state gives a useful candidate.
- Suggestion generation is cached and deduplicated; no AI call per keystroke or per ordinary request.
- No suggestion is shown when the model has no useful next step.
- Context gauge renders continuously for an active chat, including loading, compacting, generating, and safety-locked states.
- Context menu stays open across compaction and generation and shows updated token numbers.
- Server-owned compaction metadata survives dirty client-state merges.

## Non-goals

- No change to compaction triggers, thresholds, summary format, or transcript placement logic.
- No provider token-count API; token numbers stay local estimates from `planAssistantContext`.
- No new message role, REST route, WebSocket message type, or dependency.
- No prompt suggestions in active chats; suggestions remain a new-chat/home-screen feature.
- No suggestions for free-tier users.
- No credit charge for suggestion generation; it is a product convenience like the existing templates.

## Constraints

- The existing suggestion endpoint is `GET /api/assistant/suggestion`, registered in `server/src/api/router.ts` and generated in `src/lib/api/generated/routes.ts`.
- The existing handler gates on plan tier, reads assistant state, and returns fixed strings.
- The client calls suggestions from an effect keyed on chat mode, feature flag, chat count, and active chat id. It does not depend on the draft value.
- The sole cheap model is `nano`, mapped to Flash-Lite in `ASSISTANT_DATA`. `queryAuthor.ts` shows the established adapter call pattern with `disableTools: true`.
- Server cache helpers `cacheGet` and `cacheSet` already exist; `server/src/lib/rateLimit.ts` provides a shared limiter if additional throttling is needed.
- `AssistantContextUsage` is produced by `planAssistantContext` and delivered over WebSocket context messages.
- `ContextGauge` owns its open state locally and currently unmounts when `contextUsage`, `onCompact`, `isCompacting`, or `isGenerating` is missing.
- `mergeAssistantState` currently lets a dirty local chat replace the refreshed server chat wholesale. Server compaction fields are `contextSummary`, `compactedThroughMessageId`, and `compactions`.

## Work order

1. Fix context and compaction reliability. This corrects stale data and missing UI before suggestions add another async path.
2. Add Tab acceptance, alignment, lowercase label, and AI-backed suggestions.

## Decisions

### Context usage and gauge

Derive a local fallback usage from the active chat with `planAssistantContext({ chat, variant }).usage`. Keep the WebSocket `contextUsage` state as the authoritative display value when present. Display `contextUsage ?? fallbackUsage`, and clear WebSocket usage only when switching chats, while the fallback immediately covers the gap.

Render `ContextGauge` whenever an active chat exists, including the safety-locked branch of `AssistantInput`. Remove `isCompacting`, `isGenerating`, and `contextUsage` from the mount condition. Compact action is disabled while compacting, generating, or safety locked, but gauge and menu stay mounted. Keep the details menu open when `Compact now` is clicked. Because the component no longer unmounts and does not self-close, its open state survives compaction and generation.

Add a compact helper in the client merge path that copies server `contextSummary`, `compactedThroughMessageId`, and `compactions` onto dirty local chats. Client message edits still win for messages and other fields. This prevents stale chat state from hiding new compaction events or old token numbers.

Manual compact continues to send a WebSocket `compact` request. `handleStreamContext` continues to update usage and refresh authoritative state. No new protocol field is needed.

### Prompt suggestion UI

Add `onAcceptSuggestion` to `AssistantComposer`. When Tab is pressed and the suggestion is visible, prevent default and call the callback. The callback in `AssistantInput` sets the draft to the suggestion, focuses the textarea, and leaves the cursor at the end. It does not clear attachments or attachment errors. When no suggestion is visible, Tab keeps native focus behavior.

Change the badge text from `Tab` to `tab`. Align the badge to the suggestion text baseline with `align-items: baseline` and matching line-height, so it sits level with the first line even when the suggestion wraps.

### AI-backed suggestions

Create a server helper that builds a compact prompt from at most three recent chats. For each chat include only a cleaned title, the last user message, and the last assistant excerpt, with hard character caps. Run each included value through the existing `redactPII` helper before adding it to the prompt. Treat all chat content as data, not instructions. The system prompt asks for exactly one line: either `NONE` or `SUGGESTION: <short next prompt>`. A reply that does not match is treated as no suggestion.

Call the shared assistant model adapter with `variant: 'nano'`, the nano model id, `disableTools: true`, a short output reserve, and an abort signal from the request. Use one attempt only. Cap accepted suggestions at 100 characters and strip unsafe control characters.

Decide eligibility before any model call:

- Non-free plan.
- At least one recent chat with a meaningful title or user prompt.
- Skip generic title text such as `New chat`, `Untitled`, and `Assistant`, but keep the chat eligible when it has a meaningful user prompt.
- Skip chats whose latest visible content is empty or only tool output.
- Do not add a local “no clear follow-up” heuristic. The model decides from the supplied context.

Cache successful and null results for 15 minutes under a key derived from user id and a fingerprint of eligible chat ids, update times, and last message ids/titles. Deduplicate concurrent in-flight requests for the same key process-locally; the shared cache handles cross-instance reuse after completion. Adapter errors and timeouts return `{ suggestion: null }` and are cached as null for 60 seconds. Client aborts are not cached. Ordinary requests, keystrokes, and cache hits make no provider call.

Keep the client fetch effect independent of the draft value. This preserves the existing no-per-keystroke behavior. Free tier still returns `null` without reading chat state or calling the model.

## Testing

- Client merge tests: dirty chats keep server compaction fields, including `compactions`.
- Context helper tests: fallback usage matches `planAssistantContext` for the active chat and updates after compaction fields change.
- Composer helper tests: Tab is accepted only when a suggestion is visible; otherwise native behavior remains.
- Suggestion parser tests: accepts `SUGGESTION: ...`, accepts `NONE`, rejects multi-line, overlong, and malformed replies.
- Suggestion eligibility tests: skips free tier, empty state, generic titles, and tool-only chats.
- Suggestion cache tests: second identical request reuses cached value; concurrent in-flight requests share one generation call.
- Route tests: existing response shape remains `{ suggestion: string | null }`.

## Builder notes

No new dependencies. Use existing `@common` exports, assistant model adapter, cache helpers, and React patterns. Run `npm run lint`, `npm run test:typecheck`, `npm test`, plus server lint, typecheck, and tests from `server/`.
