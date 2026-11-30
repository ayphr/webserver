# Assistant device analysis tools and tool guidance

Date: 2026-11-30

## Intent and why

Iris does not use its existing tools well for device analysis. It has 34 tools, but their
descriptions are short and overlapping, and the system prompt gives no workflow guidance.
The user wants Iris to know how the tools work well enough to choose and combine them for
deep device-data analysis. No new chat rendering is wanted: results stay in the conversation
as the assistant's plain-language answer.

## Goals

- Iris can select and sequence the right workspace information for a device analysis question.
- Iris can read exact readings over an explicit time window, not only "last N hours".
- Iris can produce device summaries, fleet overviews, comparisons, anomalies, and reporting gaps
  from real workspace data.
- Tool descriptions and the system prompt teach when to use each capability, what it returns,
  its limits, and what makes an analysis complete.
- Team scope, permissions, redaction, and existing streaming behaviour stay unchanged.

## Non-goals

- No TQL query tool and no query-engine changes.
- No new chat UI, charts, tables, or rendering of tool result payloads.
- No new API routes for the browser client; assistant tools remain server-side WebSocket tools.
- No new permission levels, plan gates, model providers, or configuration.
- No changes to the landing page, dashboard, or other product surfaces.

## Anti-goals

- Adding near-duplicate tools without a distinct analysis job.
- Letting Iris silently analyse the first device when a question names a device or when several
  devices could match.
- Presenting sampled readings as exact, or inventing values when a tool returned no data.

## Constraints

- Tool names, definitions, executor map, and normalization are separate registries and must all
  be updated together (`common/types/assistantTools.ts`, `common/utils/assistantTools.ts`,
  `server/src/lib/assistantTools.ts`).
- Tool arguments come from the model and are untrusted. All new arguments are validated by
  `normalizeAssistantToolInput` before execution.
- Tool payloads are replayed to the provider after existing PII and internal-detail redaction.
- The system prompt already forbids revealing tool names, schemas, IDs, endpoints, and raw JSON
  to the user. Guidance is internal and must not weaken that rule.
- Existing device reads resolve through `resolveAssistantDevice` or `resolveAssistantScope`,
  which enforce team boundaries. New reads must use the same helpers.
- The prompt and tool definitions are sent on every model request. Guidance must stay compact.

## Approaches considered

1. **Prompt playbook and richer tool definitions only.** Immediate improvement, no new backend
   surface, but gaps around exact ranges and analysis summaries remain.
2. **Richer tool definitions only.** Smallest change, but no workflow guidance, so answer quality
   would still depend on the model's guess about sequencing.
3. **New analysis tools plus documentation.** Fills real gaps and gives the playbook concrete
   capabilities to reference, but adds schemas, executors, validation, and tests.

The user chose approach 1 and approach 3 together, excluding a query tool. This design uses a
compact system-prompt playbook, enriched descriptions for existing tools, and a bounded set of
new read-only analysis tools.

## Decisions

### New and extended tools

All new tools are read-only, marked `sensitive`, and use existing approval and redaction paths.

- `devices.data` **extended**. Add `period` (`1h`, `24h`, `2d`, `3d`, `7d`, `2w`, `30d`, `2mo`,
  `all`) and ISO `from` / `to`. Reuse `resolveDeviceTimeRange`. Keep `hours` for backwards
  compatibility. Window rule: both bounds use them as given; `from` alone pairs with `to = now`;
  `to` alone pairs with `from = to minus period` (default 24h); no bounds use `period`, falling
  back to `hours`. When more than 500 points match, return the most recent 500 exactly, with
  `truncated: true` and `totalCount`; never sample this tool. This is the exact-data tool.
- `devices.summary`. One device, one range. Returns exact count and first and last observed
  timestamps, plus per metric minimum, maximum, average, first, last, `change` (`last - first`)
  and `changePercent` (relative to `first`, or null when `first` is zero). Uses an exact Mongo
  aggregation helper over the range, not graph sampling.
- `devices.overview`. All devices in team scope, bounded by `limit` (maximum 25). Returns device
  names and serials, point counts, first and last observation, latest reading, and current online
  state from the existing uptime service. Devices are sorted by most recent upload and the result
  reports `totalDevices` and `omitted`. This is the starting point when no device is named.
- `devices.range`. Resolves `period` or `from` / `to` into an exact window and reports how many
  readings each device has in it. Used to pick a window that actually contains data before a
  deeper read.
- `devices.compare`. Two named devices over one range. Returns the same per-metric summaries for
  each and `difference` (`deviceA - deviceB`) plus `differencePercent` (relative to `deviceB`)
  for averages and latest values.
- `devices.anomalies`. One device, one range. For each metric, score each reading against the
  previous 50 readings using `(value - median) / (1.4826 * MAD)`. Require at least 20 earlier
  readings and a non-zero MAD; report `|score| >= 3.5`, strongest 20 first. Clearly labelled as
  a heuristic over the examined sample.
- `devices.gaps`. One device, one range, with `gapMinutes` (1 to 10080, default 15). Returns
  reporting gaps above that threshold, longest gap, and coverage percentage. Coverage is
  `100 * (1 - sum(reported gap durations) / elapsed time between first and last reading)`,
  clamped to 0 through 100.

`devices.summary`, `devices.compare`, `devices.range`, and `devices.overview` are exact where
they report counts or aggregates. `devices.anomalies` and `devices.gaps` read up to 5000 points
spread across the full window by the existing even-sampling helper, and must say so in their
result.

### Validation

`NormalizedAssistantToolInput` gains `period`, `from`, `to`, `compareDeviceId`, and
`gapMinutes`. There is no `deviceIds` argument. Rules:

- `period` must be one of the named values; default `24h`.
- `from` and `to` are ISO strings with an explicit timezone, at most 40 characters, matching
  `YYYY-MM-DDTHH:mm:ss(.sss)?(Z|±HH:mm)` and parsing to a finite timestamp. Loose date forms
  are rejected with a tool input error. `from` must not be after `to`.
- `limit` maximum becomes 500 for `devices.data` and stays 100 elsewhere.
- `gapMinutes` is bounded to 1 through 10080.
- Device arguments are trimmed strings with the existing 120 character cap. When a device is
  required and omitted, a single device is used automatically. With zero devices, or with more
  than one device and no name, the tool returns an error naming the available devices so Iris
  can ask or use `devices.overview`. This replaces the old silent first-device default.

### Guidance

`buildAssistantSystemPrompt` gains a short analysis playbook:

1. Identify the device or use the fleet overview. Prefer a named device over the default.
2. Choose the window. Use the user's exact dates when given; otherwise resolve a named period.
3. Read exact readings when values matter, then summarize before interpreting.
4. Cross-check with availability, logs, and alerts when explaining why readings changed.
5. State the device and window behind every claim, and say when a result is sampled or heuristic.
6. If a range has no data, say so rather than answering from a wider window without telling the user.

Existing tool definitions gain "use when", "returns", and "limits" text in their descriptions,
without exposing implementation terms to the user in final answers.

### Files

- `common/types/assistantTools.ts`: tool names, definitions, and schemas.
- `common/utils/assistantTools.ts`: argument normalization and helper tests.
- `server/src/lib/assistantTools.ts`: providers and executor wiring.
- `server/src/lib/assistantToolData.ts`: analysis implementations using scoped device helpers.
- `server/src/lib/db/dataPoints.ts`: exact aggregation helper for summaries and comparisons, and
  a bounded most-recent-points helper for `devices.data`.
- `server/src/lib/geminiAdapter.ts`: system prompt playbook.
- Tests beside each changed helper.

## Tradeoff

The richer prompt and definitions increase input tokens on every assistant request. That cost is
accepted because the request is specifically about tool selection and analysis quality. No new
plan, provider, or UI surface is introduced.

## Left to the builder

- Exact rounding, field naming inside result payloads, and the number of anomalies returned,
  within the limits above.
- Implementation order and whether the exact aggregation helper is one reusable function or two
  thin wrappers.
- Which existing test files are extended versus new, as long as normalization, scoping, and
  prompt guidance are covered.
