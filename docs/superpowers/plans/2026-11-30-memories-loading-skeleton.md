# Memories Loading Skeleton Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Center the memories tab loading state and replace plain loading text with a shared skeleton.

**Architecture:** Add one `AssistantMemoriesSkeleton` component that owns the full memories layout and fake card list. Render it from both the lazy route fallback and the panel's `isLoading` branch. Move vertical centering from the whole panel body into a dedicated body wrapper so the header stays fixed.

**Tech Stack:** React 19, TypeScript, Bun test, plain CSS, existing design tokens.

**Spec:** `docs/superpowers/specs/2026-11-30-memories-loading-skeleton.md`

## Global Constraints

- No new dependency.
- Reuse existing CSS custom properties; no one-off hex colors.
- Keep the visible heading `Memories`.
- Do not change delete, help, pagination, error, or empty-state behavior.

## Review Focus

- Slow module load: the `Suspense` fallback shows the same skeleton as the panel's first data load.
- Empty memories: `No memories yet.` stays centered in the body while the header stays at top.
- Many memories: loaded list starts at top and scrolls; centering does not clip the first card.
- Screen readers: loading status is announced once; fake skeleton cards are hidden.
- Reduced motion: shimmer animation stops.

---

### Task 1: Build shared skeleton component

**Files:**
- Create: `src/components/assistant/AssistantMemoriesSkeleton.tsx`
- Create: `src/components/assistant/AssistantMemoriesSkeleton.test.tsx`
- Modify: `src/components/assistant/AssistantMemoriesPanel.css`

**Interfaces:**
- Consumes: existing `assistant-memories__*` class vocabulary and CSS tokens.
- Produces: `export function AssistantMemoriesSkeleton()` with no props. It renders the `.assistant-memories` root with `aria-busy="true"`, the fixed `Memories` header, a centered body, `role="status"` with `sr-only` text `Loading memories…`, and five visually hidden skeleton cards.

- [ ] **Step 1: Write the failing test**

Create `src/components/assistant/AssistantMemoriesSkeleton.test.tsx` using `renderToStaticMarkup`:

```tsx
import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AssistantMemoriesSkeleton } from './AssistantMemoriesSkeleton';

describe('AssistantMemoriesSkeleton', () => {
  it('renders a centered accessible skeleton with five fake cards', () => {
    const html = renderToStaticMarkup(<AssistantMemoriesSkeleton />);

    expect(html).toContain('class="assistant-memories"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('>Memories<');
    expect(html).toContain('assistant-memories__body--centered');
    expect(html).toContain('role="status"');
    expect(html).toContain('class="sr-only">Loading memories…');
    expect(html.match(/assistant-memories__skeleton-item/g)).toHaveLength(5);
    expect(html).not.toContain('Loading memories…</div>');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test src/components/assistant/AssistantMemoriesSkeleton.test.tsx`
Expected: FAIL with missing `AssistantMemoriesSkeleton` module.

- [ ] **Step 3: Implement the component and CSS**

Create the component with the structure asserted by the test. Each fake card has two content bars, one metadata bar, and one square action placeholder. Import `./AssistantMemoriesPanel.css`.

Add CSS in `AssistantMemoriesPanel.css` for `.assistant-memories__body`, `.assistant-memories__body--centered`, `.assistant-memories__skeleton-list`, `.assistant-memories__skeleton-item`, `.assistant-memories__skeleton-line`, `.assistant-memories__skeleton-line--short`, `.assistant-memories__skeleton-meta`, and `.assistant-memories__skeleton-action`. Use the existing shimmer gradient pattern from `DashboardPage.css`, `var(--radius-sm)`, `var(--bg-surface)`, and `var(--bg-elevated)`. Add a `prefers-reduced-motion: reduce` block that sets `animation: none`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test src/components/assistant/AssistantMemoriesSkeleton.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/assistant/AssistantMemoriesSkeleton.tsx src/components/assistant/AssistantMemoriesSkeleton.test.tsx src/components/assistant/AssistantMemoriesPanel.css
git commit -m "feat(assistant): add memories skeleton component"
```

### Task 2: Use skeleton in both loading paths

**Files:**
- Modify: `src/components/assistant/AssistantMemoriesPanel.tsx`
- Modify: `src/pages/dashboard/DashboardPage.tsx`
- Modify: `src/components/assistant/AssistantMemoriesPanel.css`
- Create: `src/components/assistant/AssistantMemoriesPanel.test.tsx`

**Interfaces:**
- Consumes: `AssistantMemoriesSkeleton` from Task 1.
- Produces: loading state renders the shared skeleton; `AssistantMemoriesPanel` renders `.assistant-memories__body` around error, loading, empty, and loaded content.

- [ ] **Step 1: Write the failing test**

Create `src/components/assistant/AssistantMemoriesPanel.test.tsx` using `renderToStaticMarkup` on the panel's initial state:

```tsx
import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AssistantMemoriesPanel } from './AssistantMemoriesPanel';

describe('AssistantMemoriesPanel', () => {
  it('uses the shared skeleton while memories load', () => {
    const html = renderToStaticMarkup(<AssistantMemoriesPanel />);

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
    expect(html.match(/assistant-memories__skeleton-item/g)).toHaveLength(5);
    expect(html).not.toContain('Loading memories…</div>');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test src/components/assistant/AssistantMemoriesPanel.test.tsx`
Expected: FAIL because the panel still renders plain loading text.

- [ ] **Step 3: Replace both loading paths**

In `AssistantMemoriesPanel.tsx`, import and render `<AssistantMemoriesSkeleton />` when `isLoading`. Keep the header and modal/confirm dialog behavior outside that branch.

In `DashboardPage.tsx`, replace the `Suspense` fallback markup at lines 893-905 with `<AssistantMemoriesSkeleton />` and import it beside the lazy panel import.

- [ ] **Step 4: Fix body layout**

In `AssistantMemoriesPanel.tsx`, wrap error/loading/empty/loaded content in `.assistant-memories__body`; add `assistant-memories__body--centered` only for loading and empty states. The header remains outside that wrapper.

In `AssistantMemoriesPanel.css`, replace `.assistant-memories__inner { margin: auto 0; }` with a full-height non-centered layout. Make `.assistant-memories__body` `flex: 1`, column-oriented, and top-aligned by default; `.assistant-memories__body--centered` centers its children.

- [ ] **Step 5: Run focused tests**

Run: `bun test src/components/assistant/AssistantMemoriesSkeleton.test.tsx src/components/assistant/AssistantMemoriesPanel.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/assistant/AssistantMemoriesPanel.tsx src/components/assistant/AssistantMemoriesPanel.test.tsx src/components/assistant/AssistantMemoriesPanel.css src/pages/dashboard/DashboardPage.tsx
git commit -m "fix(assistant): center memories loading layout"
```

### Task 3: Full verification

**Files:** none.

- [ ] **Step 1: Run typecheck, full tests, lint, build**

Run:

```bash
bun x tsc -b --pretty false && bun test && bun run lint && bun run build
```

Expected: typecheck clean, 0 test failures, lint clean, build succeeds.

- [ ] **Step 2: Commit verification marker**

No commit needed if no files changed. If generated files changed, commit only intentional source changes.
