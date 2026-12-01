import { describe, expect, it } from 'bun:test';
import type { AssistantCompaction } from '@common';
import {
  buildToolSlotMarkdown,
  formatElapsedTime,
  placeCompactionEvents,
  TOOL_SLOT_PREFIX,
} from './utils';

describe('formatElapsedTime', () => {
  it('formats working time in minutes and seconds', () => {
    expect(formatElapsedTime(0, 872_000)).toBe('14m 32s');
  });

  it('uses hours when the elapsed time reaches an hour', () => {
    expect(formatElapsedTime(0, 3_661_000)).toBe('1h 1m 01s');
  });
});

const slot = (id: string) => `[[${TOOL_SLOT_PREFIX}${id}]]`;

describe('buildToolSlotMarkdown', () => {
  it('returns content untouched when there are no tool slots', () => {
    const content = '# Heading\n\n- one\n- two';
    expect(buildToolSlotMarkdown(content, [])).toBe(content);
  });

  it('inserts slots in offset order, regardless of input order', () => {
    const content = 'Intro\n\nMiddle\n\nTail';
    const result = buildToolSlotMarkdown(content, [
      { id: 'second', offset: 15 },
      { id: 'first', offset: 3 },
    ]);
    expect(result.indexOf(slot('first'))).toBeLessThan(result.indexOf(slot('second')));
    expect(result).toContain('Intro');
    expect(result).toContain('Middle');
    expect(result).toContain('Tail');
  });

  it('keeps fenced code intact and places the slot after the fence', () => {
    const content = 'Before\n\n```ts\nconst x = 1;\n```\n\nAfter';
    const result = buildToolSlotMarkdown(content, [{ id: 'code', offset: content.indexOf('const x') }]);
    expect(result).toContain('```ts\nconst x = 1;\n```');
    expect(result.indexOf(slot('code'))).toBeGreaterThan(result.indexOf('const x = 1;'));
    expect(result.indexOf(slot('code'))).toBeLessThan(result.indexOf('After'));
  });

  it('puts a slot at the end when the offset sits inside a single block', () => {
    const content = 'first line\nsecond line';
    const result = buildToolSlotMarkdown(content, [{ id: 'late', offset: 3 }]);
    expect(result.startsWith(content)).toBe(true);
    expect(result.endsWith(slot('late'))).toBe(true);
  });

  it('ignores duplicate slot ids', () => {
    const result = buildToolSlotMarkdown('One\n\nTwo', [
      { id: 'same', offset: 0 },
      { id: 'same', offset: 5 },
    ]);
    expect(result.split(slot('same')).length - 1).toBe(1);
  });
});

const event = (compactedThroughMessageId: number, createdAt: number): AssistantCompaction => ({
  createdAt,
  compactedThroughMessageId,
  beforeTokens: 344_000,
  afterTokens: 12_000,
});
const ids = (count: number) => Array.from({ length: count }, (_, index) => ({ id: index + 1 }));

describe('placeCompactionEvents', () => {
  it('anchors an event before the first message after the compacted message', () => {
    expect(placeCompactionEvents(ids(6), [event(2, 1)])).toEqual([
      { afterMessageId: 3, events: [event(2, 1)] },
    ]);
  });

  it('stacks repeated events at the same anchor in chronological order', () => {
    expect(placeCompactionEvents(ids(2), [event(2, 2), event(2, 1)])).toEqual([
      { afterMessageId: null, events: [event(2, 1), event(2, 2)] },
    ]);
  });

  it('falls back to the end when the anchor message was removed', () => {
    const messages = [1, 2, 4, 5].map((id) => ({ id }));
    expect(placeCompactionEvents(messages, [event(3, 1)])).toEqual([
      { afterMessageId: null, events: [event(3, 1)] },
    ]);
    expect(placeCompactionEvents(ids(2), [event(2, 1)])).toEqual([
      { afterMessageId: null, events: [event(2, 1)] },
    ]);
  });

  it('sorts multiple boundaries chronologically with null last', () => {
    expect(
      placeCompactionEvents(ids(6), [event(4, 5), event(2, 2), event(6, 6), event(4, 4), event(2, 1)]),
    ).toEqual([
      { afterMessageId: 3, events: [event(2, 1), event(2, 2)] },
      { afterMessageId: 5, events: [event(4, 4), event(4, 5)] },
      { afterMessageId: null, events: [event(6, 6)] },
    ]);
  });
});
