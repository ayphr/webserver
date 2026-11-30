# Composer File Paste Design

**Intent:** Let people paste images and other files into the assistant composer and have them become normal draft attachments.

**Goal:** Clipboard files pasted into the message textarea go through the same validation, upload, attachment chip, error, and removal flow as files chosen with the picker or dropped onto the composer.

**Non-goals:** No global paste listener. No inline image preview in the composer. No change to upload/storage, allowed MIME types, file size limits, or counts. No new dependency.

**Constraints:** Reuse `AssistantComposer`'s existing `onAddFiles` prop. Preserve current long-text paste-to-attachment behavior and normal short-text typing. Handle files only in the textarea paste path.

## Approaches

1. Extend the existing textarea paste handler. Detect `clipboardData.files`, then fall back to file entries in `clipboardData.items`; prevent default and pass files to `onAddFiles`. Still the smallest change; reuses all attachment behavior. Chosen.
2. Move paste handling to the composer box. Catches more focus targets, but needs duplicate-event guards when textarea paste bubbles. Rejected as unnecessary scope.
3. Global paste listener. Catches paste outside the composer and risks unrelated clipboard hijacking. Rejected.

## Design

- Extract paste classification into a small pure helper in `composerPaste.ts`.
- Helper result:
  - `files` with `File[]` when clipboard files exist.
  - `text-file` with generated `Pasted text.txt` when text is at least 1500 chars or 30 lines.
  - `text` otherwise.
- `handlePaste` dispatches:
  - `files`: `preventDefault()`, then `onAddFiles(files)`.
  - `text-file`: `preventDefault()`, then `onAddFiles([file])`.
  - `text`: let the browser insert text normally.
- When one paste contains both files and text, files win.
- Tests cover file paste, file-plus-text, long text, and short text.
