type ClipboardItemLike = {
  kind: string;
  getAsFile: () => File | null;
};

export type ComposerClipboardData = {
  files: ArrayLike<File>;
  items?: ArrayLike<ClipboardItemLike>;
  getData: (type: string) => string;
};

const PASTED_TEXT_ATTACH_MIN_CHARS = 1500;
const PASTED_TEXT_ATTACH_MIN_LINES = 30;

export type ComposerPaste =
  | { kind: 'files'; files: File[] }
  | { kind: 'text-file'; file: File }
  | { kind: 'text' };

function withPastedName(file: File): File {
  if (file.name) return file;

  const subtype = file.type.split('/')[1]?.split(';')[0] || 'bin';
  const extension = subtype === 'jpeg' ? 'jpg' : subtype;
  const label = file.type.startsWith('image/') ? 'Pasted image' : 'Pasted file';
  return new File([file], `${label}.${extension}`, { type: file.type, lastModified: file.lastModified });
}

export function parseComposerPaste(clipboardData: ComposerClipboardData): ComposerPaste {
  const files = Array.from(clipboardData.files);
  if (files.length > 0) return { kind: 'files', files };

  const itemFiles = Array.from(clipboardData.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)
    .map(withPastedName);
  if (itemFiles.length > 0) return { kind: 'files', files: itemFiles };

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
  clipboardData: ComposerClipboardData,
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
