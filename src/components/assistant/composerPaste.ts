const PASTED_TEXT_ATTACH_MIN_CHARS = 1500;
const PASTED_TEXT_ATTACH_MIN_LINES = 30;

export type ComposerPaste =
  | { kind: 'files'; files: File[] }
  | { kind: 'text-file'; file: File }
  | { kind: 'text' };

export function parseComposerPaste(clipboardData: Pick<DataTransfer, 'files' | 'getData'>): ComposerPaste {
  const files = Array.from(clipboardData.files);
  if (files.length > 0) return { kind: 'files', files };

  const text = clipboardData.getData('text/plain');
  if (!text) return { kind: 'text' };

  const lineCount = text.split(/\r\n|\r|\n/).length;
  if (text.length < PASTED_TEXT_ATTACH_MIN_CHARS && lineCount < PASTED_TEXT_ATTACH_MIN_LINES) {
    return { kind: 'text' };
  }

  return {
    kind: 'text-file',
    file: new File([text], 'Pasted text.txt', { type: 'text/plain', lastModified: Date.now() }),
  };
}

export function applyComposerPaste(
  clipboardData: Pick<DataTransfer, 'files' | 'getData'>,
  onAddFiles: ((files: File[]) => void) | undefined,
  preventDefault: () => void,
): void {
  const paste = parseComposerPaste(clipboardData);
  if (paste.kind === 'text') return;

  preventDefault();
  if (paste.kind === 'files') {
    onAddFiles?.(paste.files);
    return;
  }
  onAddFiles?.([paste.file]);
}
