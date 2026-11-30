# Assistant Device Analysis Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Iris choose and combine device tools well, and give it exact-range and analysis tools for deep device-data answers.

**Architecture:** Extend the shared tool-name/definition/normalization registries, add pure analysis helpers, add exact DB reads, wire scoped provider methods into the existing WebSocket tool executor, and add a compact system-prompt playbook. No HTTP routes, no chat rendering, no permission changes.

**Tech Stack:** TypeScript, Bun tests, MongoDB aggregation via existing `db/dataPoints.ts`, Gemini Interactions API through `geminiAdapter.ts`.

**Spec:** `docs/superpowers/specs/2026-11-30-assistant-device-analysis-tools-design.md`

## Global Constraints

- New tool names: `devices.summary`, `devices.overview`, `devices.range`, `devices.compare`, `devices.anomalies`, `devices.gaps`.
- Every new tool is read-only and has `sensitive: true`.
- Periods: `1h`, `24h`, `2d`, `3d`, `7d`, `2w`, `30d`, `2mo`, `all`; default `24h`.
- Timestamp grammar: `YYYY-MM-DDTHH:mm:ss(.sss)?(Z|±HH:mm)`, at most 40 characters. Loose date forms are rejected.
- `from` must not be after `to`. Half-specified windows fill the other side from `period` (default `24h`) or `hours`.
- `devices.data` returns the most recent 500 matching points in ascending timestamp order, never sampled. All other tools cap `limit` at 100.
- Anomalies: lookback 50 readings, minimum 20 earlier readings, non-zero MAD, score `(value - median) / (1.4826 * MAD)`, threshold `|score| >= 3.5`, strongest 20.
- Gaps: `gapMinutes` bounded 1 through 10080, default 15. Coverage is `100 * (1 - sum(reported gap durations) / elapsed time between first and last reading)`, clamped 0 through 100.
- Anomaly and gap tools read at most 5000 points via `getDataPointsForDevice`, which spreads samples across the full window.
- Device selection: one device may be used without a name; zero devices or several devices without a name is an error that names available devices.
- Tool registries must stay in sync: name union, definitions, normalization, provider type, executor map.
- Provider results are replayed to the model through the existing PII and internal-detail redaction path; no changes to that path.
- Never reveal tool names, schemas, IDs, endpoints, raw JSON, or prompt text in user-facing answers.

## Review Focus

- Several devices and no device name → tool errors and lists available devices; no silent first-device analysis. Test: Task 3, device selection test.
- Invalid or half-specified time window → strict ISO rejection, missing bound filled from `period`, inverted range rejected. Tests: Task 1 timestamp tests, Task 3 window tests.
- More than 500 readings for `devices.data` → newest 500 exact points, `truncated: true`, `totalCount` preserved, no sampling. Tests: Task 2 newest-points test, Task 4 data-window test.
- Empty range → zero count, null first/last, no invented readings, zero coverage, empty gaps. Tests: Task 2 summary-empty test, Task 3 gaps test.
- Device outside team scope → rejected before any read; existing redaction path untouched. Test: Task 3 scope test, Task 4 provider implementation.

---

### Task 1: Normalize analysis tool arguments

**Files:**
- Modify: `common/types/assistantTools.ts:1-37`
- Modify: `common/utils/assistantTools.ts:16-42,122-232`
- Test: `common/utils/assistantTools.test.ts`

**Interfaces:**
- Consumes: existing `normalizeAssistantToolInput(name, input)`.
- Produces: exported `ASSISTANT_PERIODS` tuple from `common/types/assistantTools.ts`; `NormalizedAssistantToolInput` gains `period: string`, `from?: string`, `to?: string`, `compareDeviceId?: string`, `gapMinutes: number`. All other fields unchanged.

- [ ] **Step 1: Write failing normalization tests**

Append to `common/utils/assistantTools.test.ts`:

```ts
it('normalizes explicit analysis windows and bounded analysis arguments', () => {
  const input = normalizeAssistantToolInput('devices.summary', {
    from: '2026-11-01T00:00:00Z',
    to: '2026-11-02T00:00:00+00:00',
    period: 'nonsense',
    gapMinutes: 99999,
    compareDeviceId: '  sensor-b  ',
  });
  expect(input.period).toBe('24h');
  expect(input.from).toBe('2026-11-01T00:00:00Z');
  expect(input.to).toBe('2026-11-02T00:00:00+00:00');
  expect(input.gapMinutes).toBe(10080);
  expect(input.compareDeviceId).toBe('sensor-b');
});

it('rejects loose timestamps and inverted ranges', () => {
  expect(() => normalizeAssistantToolInput('devices.summary', { from: 'yesterday' })).toThrow();
  expect(() =>
    normalizeAssistantToolInput('devices.summary', {
      from: '2026-11-02T00:00:00Z',
      to: '2026-11-01T00:00:00Z',
    }),
  ).toThrow();
});

it('allows 500 points only for devices.data', () => {
  expect(normalizeAssistantToolInput('devices.data', { limit: 999 }).limit).toBe(500);
  expect(normalizeAssistantToolInput('devices.summary', { limit: 999 }).limit).toBe(100);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test common/utils/assistantTools.test.ts`
Expected: FAIL (`period`, `from`, `to`, `gapMinutes`, `compareDeviceId` are undefined; 500 limit not applied).

- [ ] **Step 3: Implement normalization**

In `common/types/assistantTools.ts`, export:

```ts
export const ASSISTANT_PERIODS = ['1h', '24h', '2d', '3d', '7d', '2w', '30d', '2mo', 'all'] as const;
```

In `common/utils/assistantTools.ts`, add the five fields to `NormalizedAssistantToolInput` and extend `normalizeAssistantToolInput`:

```ts
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const parseWindowTimestamp = (value: unknown): string | undefined => {
  const parsed = text(value, 40);
  if (!parsed) throw new Error('time bounds must be ISO timestamps with a timezone');
  if (!ISO_WITH_ZONE.test(parsed) || !Number.isFinite(new Date(parsed).getTime())) {
    throw new Error('time bounds must be ISO timestamps with a timezone');
  }
  return parsed;
};
```

Use `oneOf(raw.period, ASSISTANT_PERIODS, '24h')` for `period`, `boundedNumber(raw.gapMinutes, 15, 1, 10_080)` for `gapMinutes`, `text(raw.compareDeviceId, 120)` for `compareDeviceId`, and `boundedNumber(raw.limit, 20, 1, name === 'devices.data' ? 500 : 100)` for `limit`. Parse `from` and `to` only when present; if both exist and `Date.parse(from) > Date.parse(to)`, throw `from must not be after to`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test common/utils/assistantTools.test.ts`
Expected: PASS, including the three new tests.

- [ ] **Step 5: Commit**

```bash
git add common/types/assistantTools.ts common/utils/assistantTools.ts common/utils/assistantTools.test.ts
git commit -m "feat(assistant): normalize device analysis tool arguments"
```

### Task 2: Exact DB reads for analysis

**Files:**
- Modify: `server/src/lib/db/dataPoints.ts:104-116`
- Test: `server/src/lib/db/dataPoints.test.ts` (create)

**Interfaces:**
- Consumes: `DataPointRange`, `buildDataPointFilter`, `buildDataPointFilter` from `server/src/lib/db/dataPointFilters.ts`.
- Produces from `server/src/lib/db/dataPoints.ts`:

```ts
export type MetricStats = { min: number; max: number; average: number; first: number; last: number };
export type DataPointRangeSummary = {
  count: number;
  first: DataPoint | null;
  last: DataPoint | null;
  metrics: Record<'temperature' | 'humidity' | 'airPressure', MetricStats | null>;
};
export const buildDataPointRangeSummaryPipeline: (
  serial: number, range?: DataPointRange,
) => Record<string, unknown>[];
export const selectNewestPoints: (points: DataPoint[], limit: number) => DataPoint[];
export const getDataPointRangeSummary: (
  serial: number, range?: DataPointRange,
) => Promise<DataPointRangeSummary>;
export const getMostRecentDataPoints: (
  serial: number, range: DataPointRange | undefined, limit: number,
) => Promise<{ points: DataPoint[]; totalCount: number; truncated: boolean }>;
```

- [ ] **Step 1: Write failing tests**

Create `server/src/lib/db/dataPoints.test.ts` with:

```ts
import { describe, expect, it } from 'bun:test';
import {
  buildDataPointRangeSummaryPipeline,
  selectNewestPoints,
} from './dataPoints';
import { buildDataPointFilter } from './dataPointFilters';

const point = (minute: number) => ({
  timestamp: new Date(Date.UTC(2026, 10, 30, 0, minute)),
  temperature: 20,
  humidity: 50,
  airPressure: 1013,
});

describe('exact device analysis reads', () => {
  it('builds a range-filtered, sorted aggregation with exact metric stats', () => {
    const range = { since: new Date('2026-11-29T00:00:00Z') };
    const pipeline = buildDataPointRangeSummaryPipeline(7, range);
    expect(pipeline[0]).toEqual({ $match: buildDataPointFilter(7, range) });
    expect(pipeline[1]).toEqual({ $sort: { timestamp: 1 } });
    const group = pipeline[2]?.$group as Record<string, unknown>;
    expect(JSON.stringify(group)).toContain('$min');
    expect(JSON.stringify(group)).toContain('$max');
    expect(JSON.stringify(group)).toContain('$avg');
    expect(JSON.stringify(group)).toContain('$first');
    expect(JSON.stringify(group)).toContain('$last');
  });

  it('selects the newest points in ascending order without sampling', () => {
    const points = [point(0), point(1), point(2), point(3)];
    expect(selectNewestPoints(points, 2)).toEqual([point(2), point(3)]);
    expect(selectNewestPoints(points, 10)).toEqual(points);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test server/src/lib/db/dataPoints.test.ts`
Expected: FAIL (exports do not exist).

- [ ] **Step 3: Implement DB helpers**

In `server/src/lib/db/dataPoints.ts`:

- `buildDataPointRangeSummaryPipeline` returns `[{ $match: buildDataPointFilter(serial, range) }, { $sort: { timestamp: 1 } }, { $group: ... }]`. Group fields: `count: { $sum: 1 }`, `firstTimestamp: { $first: '$timestamp' }`, `lastTimestamp: { $last: '$timestamp' }`, and one nested object per metric with `min`, `max`, `average`, `first`, `last` accumulators.
- `getDataPointRangeSummary` calls `getCollection('dataPoints')`, `trackMongoOperation('aggregate', DATA_POINTS_COLLECTION)`, runs the pipeline, and maps the single row to `DataPointRangeSummary`. Empty rows return `{ count: 0, first: null, last: null, metrics: { temperature: null, humidity: null, airPressure: null } }`.
- `selectNewestPoints` returns `points.slice(-limit)` without mutating the input.
- `getMostRecentDataPoints` calls `countDocuments` with the range filter, then `.find(filter, { projection: { _id: 0, timestamp: 1, temperature: 1, humidity: 1, airPressure: 1 } }).sort({ timestamp: -1 }).limit(limit)`, maps with `toDataPoint`, reverses to ascending order, and sets `truncated: totalCount > limit`. Return empty points with `totalCount: 0` when the count is zero.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test server/src/lib/db/dataPoints.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/lib/db/dataPoints.ts server/src/lib/db/dataPoints.test.ts
git commit -m "feat(assistant): add exact range aggregation helpers"
```

### Task 3: Pure analysis helpers

**Files:**
- Create: `server/src/lib/assistantAnalysis.ts`
- Test: `server/src/lib/assistantAnalysis.test.ts`

**Interfaces:**
- Consumes: `NormalizedAssistantToolInput` from `@common`, `DataPoint`, `DataPointRangeSummary`, `MetricStats` from `./db`.
- Produces:

```ts
export const ASSISTANT_ANALYSIS_SAMPLE_LIMIT = 5000;
export const selectAssistantDevice: <T extends { serial: number; name?: string }>(
  devices: T[], deviceId?: string,
) => T;
export const assertDeviceInScope: <T extends { teamId: string }>(
  device: T, scopeUuid: string,
) => T;
export const resolveAssistantWindow: (
  input: Pick<NormalizedAssistantToolInput, 'period' | 'from' | 'to' | 'hours'>,
  now?: number,
) => { since?: Date; until?: Date; period: string };
export const addMetricChanges: (
  summary: DataPointRangeSummary,
) => DataPointRangeSummary & {
  changes: Record<'temperature' | 'humidity' | 'airPressure', { change: number; changePercent: number | null } | null>;
};
export const compareMetricSummaries: (
  a: DataPointRangeSummary, b: DataPointRangeSummary,
) => Record<'temperature' | 'humidity' | 'airPressure', {
  average: { difference: number; differencePercent: number | null };
  last: { difference: number; differencePercent: number | null };
} | null>;
export const findMetricAnomalies: (
  points: DataPoint[],
) => Array<{ timestamp: string; metric: string; value: number; score: number }>;
export const findReportingGaps: (
  points: DataPoint[], gapMinutes: number,
) => { gaps: Array<{ from: string; to: string; durationMs: number }>; longestGapMs: number; coveragePercent: number };
```

- [ ] **Step 1: Write failing tests**

Create `server/src/lib/assistantAnalysis.test.ts`:

```ts
import { describe, expect, it } from 'bun:test';
import {
  addMetricChanges,
  assertDeviceInScope,
  compareMetricSummaries,
  findMetricAnomalies,
  findReportingGaps,
  resolveAssistantWindow,
  selectAssistantDevice,
} from './assistantAnalysis';

const devices = [
  { serial: 1, name: 'Kitchen' },
  { serial: 2, name: 'Garage' },
];
const metrics = (value: number) => ({
  temperature: { min: value, max: value, average: value, first: value, last: value },
  humidity: { min: 50, max: 50, average: 50, first: 50, last: 50 },
  airPressure: { min: 1013, max: 1013, average: 1013, first: 1013, last: 1013 },
});
const summary = (value: number) => ({ count: 1, first: null, last: null, metrics: metrics(value) });

describe('assistant analysis helpers', () => {
  it('never silently picks a device when several devices exist', () => {
    expect(selectAssistantDevice(devices, 'Garage').serial).toBe(2);
    expect(() => selectAssistantDevice(devices)).toThrow('Kitchen, Garage');
    expect(() => selectAssistantDevice([])).toThrow('no devices');
    expect(() => assertDeviceInScope({ teamId: 'other' }, 'mine')).toThrow('outside your team scope');
    expect(assertDeviceInScope({ teamId: 'mine', serial: 1 }, 'mine').serial).toBe(1);
  });

  it('resolves both explicit bounds, a from-only window, a to-only window, and all time', () => {
    const input = (extra: Record<string, unknown>) =>
      ({ period: '24h', hours: 24, ...extra }) as Parameters<typeof resolveAssistantWindow>[0];
    const now = Date.parse('2026-11-30T12:00:00Z');
    const both = resolveAssistantWindow(input({
      from: '2026-11-01T00:00:00Z', to: '2026-11-02T00:00:00Z',
    }), now);
    expect(both.since?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(both.until?.toISOString()).toBe('2026-11-02T00:00:00.000Z');
    expect(resolveAssistantWindow(input({ from: '2026-11-29T00:00:00Z' }), now).until?.toISOString())
      .toBe('2026-11-30T12:00:00.000Z');
    expect(resolveAssistantWindow(input({
      period: '7d', to: '2026-11-30T00:00:00Z',
    }), now).since?.toISOString()).toBe('2026-11-23T00:00:00.000Z');
    expect(resolveAssistantWindow(input({ period: 'all' }), now).since).toBeUndefined();
  });

  it('adds absolute and percent change with null for a zero baseline', () => {
    expect(addMetricChanges(summary(20)).changes.temperature).toEqual({ change: 0, changePercent: 0 });
    const zero = summary(0);
    expect(addMetricChanges(zero).changes.temperature?.changePercent).toBeNull();
  });

  it('compares two devices as A minus B with percent relative to B', () => {
    const result = compareMetricSummaries(summary(20), summary(10));
    expect(result.temperature).toMatchObject({
      average: { difference: 10, differencePercent: 100 },
      last: { difference: 10, differencePercent: 100 },
    });
  });

  it('flags a rolling anomaly but rejects short or flat history', () => {
    const points = Array.from({ length: 30 }, (_, index) => ({
      timestamp: new Date(Date.UTC(2026, 10, 30, 0, index)),
      temperature: 20 + (index % 2), humidity: 50, airPressure: 1013,
    }));
    points[29] = { ...points[29]!, temperature: 40 };
    expect(findMetricAnomalies(points)).toContainEqual({
      timestamp: points[29]!.timestamp.toISOString(), metric: 'temperature', value: 40, score: expect.any(Number),
    });
    expect(findMetricAnomalies(points.slice(0, 10))).toEqual([]);
    expect(findMetricAnomalies(points.map((point) => ({ ...point, temperature: 20 })))).toEqual([]);
  });

  it('reports gaps and coverage from first to last reading', () => {
    const points = [
      { timestamp: new Date('2026-11-30T00:00:00Z'), temperature: 20, humidity: 50, airPressure: 1013 },
      { timestamp: new Date('2026-11-30T00:30:00Z'), temperature: 20, humidity: 50, airPressure: 1013 },
    ];
    const result = findReportingGaps(points, 15);
    expect(result.gaps).toHaveLength(1);
    expect(result.longestGapMs).toBe(30 * 60 * 1000);
    expect(result.coveragePercent).toBe(0);
    expect(findReportingGaps([], 15)).toEqual({ gaps: [], longestGapMs: 0, coveragePercent: 0 });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test server/src/lib/assistantAnalysis.test.ts`
Expected: FAIL (module does not exist).

- [ ] **Step 3: Implement helpers**

Create `server/src/lib/assistantAnalysis.ts`:

- `selectAssistantDevice`: match `deviceId` against `String(serial)` and case-insensitive name; throw `Device not found: <id>` when unmatched. With no `deviceId`, return a single device, throw `No devices are linked to your account` for zero, or throw `Several devices match; name one of: <name or serial, comma separated>` for several.
- `assertDeviceInScope`: return the device when `device.teamId === scopeUuid`; otherwise throw `Device is outside your team scope`.
- `resolveAssistantWindow`: delegate period durations to `resolveDeviceTimeRange(period, from, to, now)` from `./deviceDataService`; do not duplicate the duration map. For `from` only, pass `to = new Date(now).toISOString()`. For `to` only, derive the missing start by calling `resolveDeviceTimeRange(period, undefined, undefined, now)`, computing `durationMs = now - since.getTime()` when `since` exists, and passing `from = new Date(Date.parse(to) - durationMs).toISOString()`; when `since` is absent (`all`), pass `from = undefined`. With neither bound, call the helper directly. Return `{ since, until, period }`.
- `addMetricChanges`: `change = last - first`, `changePercent = first === 0 ? null : (change / first) * 100`; round to 3 decimals. Null metric stats stay null.
- `compareMetricSummaries`: for each metric, return `average` and `last` objects. Inside each, `difference = a.value - b.value` and `differencePercent` is relative to `b`, null when `b` is zero. Round to 3 decimals. Null on either side gives null.
- `findMetricAnomalies`: for each point after at least 20 earlier points, per metric compute median and MAD over the previous 50 values; skip when MAD is zero; score `(value - median) / (1.4826 * MAD)`; keep `|score| >= 3.5`, sort by descending absolute score, cap at 20, and return ISO timestamps.
- `findReportingGaps`: sort points ascending, find consecutive gaps above `gapMinutes * 60_000`, return ISO bounds and duration, longest gap, and coverage from the Global Constraints formula. Zero or one point returns no gaps and coverage 0.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test server/src/lib/assistantAnalysis.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/lib/assistantAnalysis.ts server/src/lib/assistantAnalysis.test.ts
git commit -m "feat(assistant): add pure device analysis helpers"
```

### Task 4: Scoped analysis providers

**Files:**
- Modify: `server/src/lib/assistantToolData.ts:55-77,235-262`
- Modify: `server/src/lib/assistantTools.ts:26-35,58-96`
- Test: `server/src/lib/assistantTools.test.ts`

**Interfaces:**
- Consumes: `resolveAssistantScope`, `resolveAssistantDevice`, `selectAssistantDevice`, `assertDeviceInScope`, `resolveAssistantWindow`, `addMetricChanges`, `compareMetricSummaries`, `findMetricAnomalies`, `findReportingGaps`, `getDataPointRangeSummary`, `getMostRecentDataPoints`, `getDataPointsForDevice`, `getDataPointStats`, `getDeviceUptime`.
- Produces on `extendedAssistantToolData`: `summarizeDevice(userUuid, input)`, `listDeviceOverview(userUuid, limit)`, `analyzeDeviceRange(userUuid, input)`, `compareDevices(userUuid, input)`, `analyzeAnomalies(userUuid, input)`, `analyzeDeviceGaps(userUuid, input)`. Updated `defaultProviders.readDeviceData(userUuid, input)` accepts `period`, `from`, `to`, `hours`, `metric`, `limit`.

- [ ] **Step 1: Write failing executor tests**

Append to `server/src/lib/assistantTools.test.ts` inside the existing describe block:

```ts
it('executes analysis tools against registered providers', async () => {
  const calls: string[] = [];
  registerAssistantDataProviders({
    async summarizeDevice() {
      calls.push('summary');
      return { serial: 1, count: 12 };
    },
    async listDeviceOverview() {
      calls.push('overview');
      return { devices: [], totalDevices: 0, omitted: 0 };
    },
    async analyzeDeviceRange() {
      calls.push('range');
      return { devices: [] };
    },
    async compareDevices() {
      calls.push('compare');
      return { devices: [] };
    },
    async analyzeAnomalies() {
      calls.push('anomalies');
      return { anomalies: [], sampled: false };
    },
    async analyzeDeviceGaps() {
      calls.push('gaps');
      return { gaps: [], coveragePercent: 100 };
    },
  });

  for (const name of [
    'devices.summary', 'devices.overview', 'devices.range',
    'devices.compare', 'devices.anomalies', 'devices.gaps',
  ] as const) {
    const result = await executeAssistantTool(name, {
      ...baseContext,
      toolId: name,
      input: { deviceId: '1', compareDeviceId: '2' },
    });
    expect(result.status).toBe('ok');
    expect(result.name).toBe(name);
  }
  expect(calls).toEqual(['summary', 'overview', 'range', 'compare', 'anomalies', 'gaps']);
});
```

Also add a test that overrides `readDeviceData`. Assert the provider receives `period`, `from`, and `to` from the normalized input, and that the executor returns the provider's `truncated`, `totalCount`, and `dataPoints` fields unchanged.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test server/src/lib/assistantTools.test.ts`
Expected: FAIL (provider methods and executor entries are missing).

- [ ] **Step 3: Implement providers**

In `server/src/lib/assistantToolData.ts`:

- Change `resolveAssistantDevice` to call `selectAssistantDevice(scope.devices, deviceId)` and `assertDeviceInScope(device, scope.scopeUuid)` so the Global Constraints device and team rules apply to every device tool. Remove the inline team-boundary check.
- Update `forecastDevice` only if it reads devices directly; otherwise leave it unchanged.
- Add the six methods to `extendedAssistantToolData`:
  - `summarizeDevice`: resolve device, resolve window from `input`, call `getDataPointRangeSummary`, wrap with `addMetricChanges`, return `{ serial, name, window, count, first, last, metrics, changes }`.
  - `listDeviceOverview`: resolve scope, sort devices by `lastUploadAt ?? registeredAt` descending, take `limit` (max 25), get `getDataPointStats` for all scoped devices and `getDeviceUptime` for returned ones, return `{ devices: [{ serial, name, dataPointCount, latestDataPoint, online }], totalDevices, omitted }`.
  - `analyzeDeviceRange`: resolve scope, resolve window, call `getDataPointRangeSummary` per device limited to 25, return `{ window, devices: [{ serial, name, count, first, last }], totalDevices }`.
  - `compareDevices`: resolve device A from `deviceId` and device B from `compareDeviceId`, resolve window, summarize both, return `{ window, deviceA, deviceB, comparison }` from `compareMetricSummaries`.
  - `analyzeAnomalies`: resolve device, resolve window, call `getDataPointsForDevice(device.serial, { ...window, maxPoints: ASSISTANT_ANALYSIS_SAMPLE_LIMIT })`, return `{ serial, name, window, examined: points.length, totalCount, sampled: points.length < totalCount, anomalies: findMetricAnomalies(points) }`.
  - `analyzeDeviceGaps`: same read shape, return `{ serial, name, window, examined, totalCount, sampled, gapMinutes, ...findReportingGaps(points, input.gapMinutes) }`.

In `server/src/lib/assistantTools.ts`:

- Change `AssistantDataProviders['readDeviceData']` input pick to `'deviceId' | 'metric' | 'period' | 'from' | 'to' | 'hours' | 'limit'`.
- Rewrite `defaultProviders.readDeviceData`: resolve device, resolve window, call `getMostRecentDataPoints(device.serial, window, input.limit)`, apply the existing metric projection, and return `{ serial, name, metric, window, totalCount, truncated, dataPoints }`. Remove the `Date.now() - hours` calculation.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test server/src/lib/assistantTools.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/lib/assistantToolData.ts server/src/lib/assistantTools.ts server/src/lib/assistantTools.test.ts
git commit -m "feat(assistant): wire scoped device analysis providers"
```

### Task 5: Register tool definitions and executors

**Files:**
- Modify: `common/types/assistantTools.ts:1-37,100-554`
- Modify: `server/src/lib/assistantTools.ts:204-418`
- Test: `common/utils/assistantTools.test.ts`, `server/src/lib/assistantTools.test.ts`

**Interfaces:**
- Consumes: provider methods from Task 4.
- Produces: seven new `AssistantToolName` entries including extended `devices.data`, definitions with schemas, and executor entries for all seven.

- [ ] **Step 1: Write failing registration tests**

Add `ASSISTANT_TOOL_DEFINITIONS` and `ASSISTANT_TOOL_NAMES` to the existing import from `../types` at the top of `common/utils/assistantTools.test.ts`, then append:

```ts
it('registers the device analysis tools with exact-range schemas', () => {
  for (const name of [
    'devices.summary', 'devices.overview', 'devices.range',
    'devices.compare', 'devices.anomalies', 'devices.gaps',
  ] as const) {
    expect(ASSISTANT_TOOL_NAMES).toContain(name);
    expect(ASSISTANT_TOOL_DEFINITIONS[name].sensitive).toBe(true);
    expect(ASSISTANT_TOOL_DEFINITIONS[name].description).toMatch(/Use when/);
    expect(ASSISTANT_TOOL_DEFINITIONS[name].description).toMatch(/Returns/);
  }
  const data = ASSISTANT_TOOL_DEFINITIONS['devices.data'];
  const properties = data.parameters?.properties as Record<string, unknown>;
  expect(Object.keys(properties)).toEqual(
    expect.arrayContaining(['deviceId', 'metric', 'hours', 'period', 'from', 'to', 'limit']),
  );
  expect((properties.limit as { maximum: number }).maximum).toBe(500);
});
```

Append to `server/src/lib/assistantTools.test.ts`:

```ts
it('treats every registered tool as executable', async () => {
  const { ASSISTANT_TOOL_NAMES } = await import('@common');
  for (const name of ASSISTANT_TOOL_NAMES) {
    const result = await executeAssistantTool(name, { ...baseContext, toolId: name, input: {} });
    expect(result.name).toBe(name);
    expect(['ok', 'error']).toContain(result.status);
  }
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test common/utils/assistantTools.test.ts server/src/lib/assistantTools.test.ts`
Expected: FAIL (new names and definitions missing).

- [ ] **Step 3: Register names, definitions, and executors**

In `common/types/assistantTools.ts`:

- Add the six new names to `ASSISTANT_TOOL_NAMES` beside `devices.data`.
- Add `period` (enum from `ASSISTANT_PERIODS`), `from`, `to` string properties and `limit` maximum 500 to `devices.data` schema.
- Add definitions for the six new tools. Schemas: `devices.summary`/`devices.anomalies`/`devices.gaps` take `deviceId`, `period`, `from`, `to` (and `gapMinutes` for gaps); `devices.overview` takes `limit` maximum 25; `devices.range` takes `period`, `from`, `to`, `limit` maximum 25; `devices.compare` takes `deviceId`, `compareDeviceId`, `period`, `from`, `to`. All use `additionalProperties: false`.
- Rewrite every `description` in `ASSISTANT_TOOL_DEFINITIONS` to the pattern `Use when <situation>. Returns <payload>. Limits: <bounds or empty caveat>.` Keep `permissionLabel`, `sensitive`, `interactive`, and all existing schema fields unchanged.
- For `devices.data`, state that it returns exact newest readings with a truncation flag, not sampled data. For `devices.overview`, state that it is the starting point when no device is named.

In `server/src/lib/assistantTools.ts`, add one executor per new tool following the existing `readProvider` pattern, passing the normalized input to the matching provider from Task 4. Do not add any tool to `MUTATION_TOOL_NAMES`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test common/utils/assistantTools.test.ts server/src/lib/assistantTools.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add common/types/assistantTools.ts server/src/lib/assistantTools.ts common/utils/assistantTools.test.ts server/src/lib/assistantTools.test.ts
git commit -m "feat(assistant): register device analysis tools"
```

### Task 6: System-prompt analysis playbook

**Files:**
- Modify: `server/src/lib/geminiAdapter.ts:52-67`
- Test: `server/src/lib/geminiAdapter.test.ts`

**Interfaces:**
- Consumes: tool names and purposes from Task 5 only as prose; no code imports.
- Produces: updated `buildAssistantSystemPrompt(): string`.

- [ ] **Step 1: Write failing prompt test**

Append to `server/src/lib/geminiAdapter.test.ts`:

```ts
import { buildAssistantSystemPrompt } from './geminiAdapter';

it('teaches a device analysis workflow without exposing internals', () => {
  const prompt = buildAssistantSystemPrompt();
  for (const phrase of [
    'fleet overview',
    'exact dates',
    'summarize before interpreting',
    'availability, logs, and alerts',
    'sampled or a heuristic',
    'say so rather than',
  ]) {
    expect(prompt.toLowerCase()).toContain(phrase);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test server/src/lib/geminiAdapter.test.ts`
Expected: FAIL (phrases absent).

- [ ] **Step 3: Add playbook lines**

Add six lines to the array in `buildAssistantSystemPrompt`, keeping the existing internals-concealment line unchanged:

```
'Device analysis workflow: identify the device from the user’s words; when no device is named, start with a fleet overview and ask if several devices could match.',
'Choose the window from the user’s exact dates when given; otherwise pick a named period and check that the window contains readings before analysing it.',
'Read exact readings when individual values matter, then summarize before interpreting; report the device and window behind every claim.',
'When explaining a change, cross-check with availability, logs, and alerts instead of guessing a cause.',
'State when a result is sampled, truncated, or heuristic; never present a sample as every reading.',
'If the chosen range has no readings, say so rather than answering from a wider window without telling the user.',
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test server/src/lib/geminiAdapter.test.ts`
Expected: PASS.

- [ ] **Step 5: Run full verification and commit**

Run: `bun x tsc -b --pretty false && bun test`
Expected: typecheck clean; all tests pass.

```bash
git add server/src/lib/geminiAdapter.ts server/src/lib/geminiAdapter.test.ts
git commit -m "feat(assistant): teach device analysis workflow in prompt"
```
