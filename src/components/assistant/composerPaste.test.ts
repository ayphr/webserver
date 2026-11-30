import { describe, expect, it } from 'bun:test';
import { applyComposerPaste, parseComposerPaste } from './composerPaste';

const clipboard = (
  files: File[],
  text = '',
  items: Array<{ kind: string; getAsFile: () => File | null }> = [],
) => ({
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
    expect(result.file.type.startsWith('text/plain')).toBe(true);
    expect(await result.file.text()).toBe(text);
  });

  it('classifies files exposed only through clipboard items as files', () => {
    const image = new File(['img'], 'shot.png', { type: 'image/png' });
    const item = { kind: 'file', getAsFile: () => image };

    expect(parseComposerPaste(clipboard([], '/Users/me/Pictures/shot.png', [item]))).toEqual({
      kind: 'files',
      files: [image],
    });
  });

  it('names nameless clipboard image files', () => {
    const image = new File(['img'], '', { type: 'image/png' });
    const item = { kind: 'file', getAsFile: () => image };

    const result = parseComposerPaste(clipboard([], '', [item]));

    expect(result.kind).toBe('files');
    if (result.kind !== 'files') return;
    expect(result.files[0]?.name).toBe('Pasted image.png');
  });

  it('classifies short and empty pastes as text', () => {
    expect(parseComposerPaste(clipboard([], 'short text'))).toEqual({ kind: 'text' });
    expect(parseComposerPaste(clipboard([]))).toEqual({ kind: 'text' });
  });
});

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
