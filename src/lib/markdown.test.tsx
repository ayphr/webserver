import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from '../../common/utils/markdown';
import { MarkdownRenderer } from './markdown';

describe('MarkdownRenderer nested lists', () => {
  it('renders child bullets inside the parent list item', () => {
    const markdown = new Markdown('* Parent\n  * Child one\n  * Child two');
    const html = renderToStaticMarkup(<MarkdownRenderer markdown={markdown} />);
    expect(html).toContain('<li><span>Parent</span><ul><li><span>Child one</span></li><li><span>Child two</span></li></ul></li>');
  });
});
