import { describe, expect, it } from 'bun:test';
import { Markdown } from './markdown';

describe('nested markdown lists', () => {
  it('parses indented bullets as children of the preceding bullet', () => {
    const markdown = new Markdown('* Parent\n  * Child one\n  * Child two\n* Next');
    const blocks = markdown.blocks();

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== 'bullets') throw new Error('expected a bullets block');

    expect(blocks[0].items).toHaveLength(2);

    const parent = blocks[0].items[0];
    if (!parent) throw new Error('expected a parent item');
    expect(parent.children).toHaveLength(1);

    const childList = parent.children[0];
    if (childList?.kind !== 'bullets') throw new Error('expected a child bullets block');
    expect(childList.items).toHaveLength(2);

    const next = blocks[0].items[1];
    if (!next) throw new Error('expected a next item');
    expect(next.children).toHaveLength(0);
  });

  it('parses three levels of nested bullets', () => {
    const markdown = new Markdown('* Parent\n  * Child\n    * Grandchild');
    const blocks = markdown.blocks();
    const parent = blocks[0]?.kind === 'bullets' ? blocks[0].items[0] : undefined;
    const child = parent?.children[0]?.kind === 'bullets' ? parent.children[0].items[0] : undefined;
    expect(child?.children[0]?.kind).toBe('bullets');
  });

  it('round trips nested bullets through sanitize', () => {
    const markdown = new Markdown('* **6.1** Providing the Service\n  * Create an Account.\n  * Join a Team.');
    expect(markdown.sanitize()).toBe('- **6.1** Providing the Service\n  - Create an Account.\n  - Join a Team.');
  });

  it('does not nest bullets after a paragraph', () => {
    const markdown = new Markdown('* First\n\nParagraph\n\n  * Orphan');
    const blocks = markdown.blocks();
    const list = blocks.find((block) => block.kind === 'bullets');
    if (!list || list.kind !== 'bullets') throw new Error('expected a bullets block');
    expect(list.items).toHaveLength(1);
    expect(list.items[0]?.children).toHaveLength(0);
  });
});
