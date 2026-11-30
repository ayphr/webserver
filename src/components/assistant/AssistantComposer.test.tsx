import { describe, expect, it } from 'bun:test';
import { parseComposerPaste } from './AssistantComposer';

const clipboard = (files: File[], text = '') =>
  ({
    files,
    getData: (type: string) => (type === 'text/plain' ? text : ''),
  }) as Pick<DataTransfer, 'files' | 'getData'>;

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

  it('classifies short and empty pastes as text', () => {
    expect(parseComposerPaste(clipboard([], 'short text'))).toEqual({ kind: 'text' });
    expect(parseComposerPaste(clipboard([]))).toEqual({ kind: 'text' });
  });
});
