# Composer File Paste Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Paste images and other files into the assistant composer as normal attachments.

**Architecture:** Extract the textarea paste decision into a pure helper in `composerPaste.ts`. The textarea handler dispatches its result to the existing `onAddFiles` prop, so validation, upload, chips, errors, and removal stay unchanged.

**Tech Stack:** React 19, TypeScript, Bun test, existing assistant attachment pipeline.

**Spec:** `docs/superpowers/specs/2026-11-30-composer-file-paste-design.md`

## Global Constraints

- No new dependency.
- Reuse `AssistantComposer`'s existing `onAddFiles` prop.
- Preserve long-text paste-to-attachment behavior and normal short-text typing.
- Files win when one paste contains both files and text.
- Handle files only in the textarea paste path.

## Review Focus

- Clipboard image file: helper returns `kind: 'files'` with the image File, so the composer uploads it instead of typing text.
- Clipboard non-image file: helper returns `kind: 'files'` for a PDF or other file, not only images.
- Mixed file and text paste: helper returns `kind: 'files'` and ignores text.
- Long pasted text: helper returns `kind: 'text-file'` with `Pasted text.txt`, `text/plain`, and exact pasted content.
- Short or empty paste: helper returns `kind: 'text'` so the browser inserts text normally.

---

### Task 1: Add paste classifier

**Files:**
- Modify: `src/components/assistant/AssistantComposer.tsx:106-108`
- Test: `src/components/assistant/composerPaste.test.ts`

**Interfaces:**
- Consumes: existing constants `PASTED_TEXT_ATTACH_MIN_CHARS = 1500` and `PASTED_TEXT_ATTACH_MIN_LINES = 30`.
- Produces: exported `type ComposerPaste = { kind: 'files'; files: File[] } | { kind: 'text-file'; file: File } | { kind: 'text' }`, exported `ComposerClipboardData`, and exported `parseComposerPaste(clipboardData: ComposerClipboardData): ComposerPaste`.

- [ ] **Step 1: Write the failing test**

Create `src/components/assistant/composerPaste.test.ts`:

```tsx
import { describe, expect, it } from 'bun:test';
import { type ComposerClipboardData, parseComposerPaste } from './composerPaste';

const clipboard = (
  files: File[],
  text = '',
  items: Array<{ kind: string; getAsFile: () => File | null }> = [],
): ComposerClipboardData => ({
  files,
  items,
  getData: (type: string) => (type === 'text/plain' ? text : ''),
});

describe('parseComposerPaste', () => {
  it('classifies pasted image and document files as files', () => {
    const image = new File(['img'], 'shot.png', { type: 'image/png' });
    const pdf = new File(['pdf'], 'report.pdf', { type: 'application/pdf' });

    expect(parseComposerPaste(clipboard([image, pdf], 'ignored text'))).toEqual({
      kind: 'files',
      files: [image, pdf],
    });
  });

  it('classifies long pasted text as a text file attachment', async () => {
    const text = 'line\n'.repeat(30);
    const result = parseComposerPaste(clipboard([], text));

    expect(result.kind).toBe('text-file');
    if (result.kind !== 'text-file') return;
    expect(result.file.name).toBe('Pasted text.txt');
    expect(result.file.type).toBe('text/plain');
    expect(await result.file.text()).toBe(text);
  });

  it('classifies short and empty pastes as text', () => {
    expect(parseComposerPaste(clipboard([], 'short text'))).toEqual({ kind: 'text' });
    expect(parseComposerPaste(clipboard([]))).toEqual({ kind: 'text' });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test src/components/assistant/composerPaste.test.ts`
Expected: FAIL because `parseComposerPaste` is not exported yet.

- [ ] **Step 3: Implement `parseComposerPaste`**

Add the exported type and function next to `PASTED_TEXT_ATTACH_MIN_CHARS` in `composerPaste.ts`. Classify clipboard files first, then long text using the existing char/line thresholds, then plain text. Generate the text attachment with `new File([text], 'Pasted text.txt', { type: 'text/plain', lastModified: Date.now() })`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test src/components/assistant/composerPaste.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/assistant/AssistantComposer.tsx src/components/assistant/composerPaste.ts src/components/assistant/composerPaste.test.ts docs/superpowers/specs/2026-11-30-composer-file-paste-design.md docs/superpowers/plans/2026-11-30-composer-file-paste.md
git commit -m "test(assistant): classify composer paste input"
```

### Task 2: Dispatch pasted files to the attachment pipeline

**Files:**
- Modify: `src/components/assistant/AssistantComposer.tsx:321-334`
- Modify: `src/components/assistant/composerPaste.test.ts`

**Interfaces:**
- Consumes: `parseComposerPaste` from Task 1 and existing `onAddFiles?: (files: File[]) => void` prop.
- Produces: exported `applyComposerPaste(clipboardData: ComposerClipboardData, onAddFiles: ((files: File[]) => void) | undefined, preventDefault: () => void): void`. The textarea handler delegates to it.

- [ ] **Step 1: Write the failing dispatch test**

Append to `src/components/assistant/composerPaste.test.ts`:

```tsx
import { applyComposerPaste, parseComposerPaste } from './composerPaste';

describe('applyComposerPaste', () => {
  it('sends pasted files to the attachment pipeline', () => {
    const image = new File(['img'], 'shot.png', { type: 'image/png' });
    let prevented = 0;
    let added: File[] = [];

    applyComposerPaste(clipboard([image]), (files) => { added = files; }, () => { prevented += 1; });

    expect(prevented).toBe(1);
    expect(added).toEqual([image]);
  });

  it('sends long pasted text as one attachment', () => {
    let prevented = 0;
    let added: File[] = [];

    applyComposerPaste(clipboard([], 'line\n'.repeat(30)), (files) => { added = files; }, () => { prevented += 1; });

    expect(prevented).toBe(1);
    expect(added).toHaveLength(1);
    expect(added[0]?.name).toBe('Pasted text.txt');
  });

  it('leaves short pasted text to the browser', () => {
    let prevented = 0;
    let added: File[] = [];

    applyComposerPaste(clipboard([], 'short text'), (files) => { added = files; }, () => { prevented += 1; });

    expect(prevented).toBe(0);
    expect(added).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test src/components/assistant/composerPaste.test.ts`
Expected: FAIL because `applyComposerPaste` is not exported yet.

- [ ] **Step 3: Implement dispatch and replace `handlePaste` body**

In `composerPaste.ts`, add `applyComposerPaste` using `parseComposerPaste`:
- `files`: call `preventDefault()` then `onAddFiles?.(files)`.
- `text-file`: call `preventDefault()` then `onAddFiles?.([file])`.
- `text`: return without calling either callback.

Replace the `handlePaste` body with `applyComposerPaste(e.clipboardData, onAddFiles, () => e.preventDefault())`.

- [ ] **Step 4: Run focused tests**

Run: `bun test src/components/assistant/composerPaste.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/assistant/AssistantComposer.tsx src/components/assistant/composerPaste.ts src/components/assistant/composerPaste.test.ts
git commit -m "feat(assistant): attach pasted composer files"
```

### Task 3: Full verification

**Files:** none.

- [ ] **Step 1: Run typecheck, full tests, lint, build**

Run:

```bash
bun x tsc -b --pretty false && bun test && bun run lint && bun run build
```

Expected: typecheck clean, 0 test failures, lint clean, build succeeds.

- [ ] **Step 2: No commit needed**

No source change in this task.
