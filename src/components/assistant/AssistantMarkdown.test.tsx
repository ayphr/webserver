import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MARKDOWN_COMPONENTS } from './assistantMarkdownComponents';
import { Anchor, Paragraph, Pre } from './assistantMarkdownRenderers';
import { AssistantMarkdown } from './AssistantMarkdown';

describe('assistant markdown rendering', () => {
  it('keeps ReactMarkdown component types stable across renders', () => {
    expect(MARKDOWN_COMPONENTS.a).toBe(Anchor);
    expect(MARKDOWN_COMPONENTS.p).toBe(Paragraph);
    expect(MARKDOWN_COMPONENTS.pre).toBe(Pre);
  });

  it('still substitutes tool slots into markdown paragraphs', () => {
    const html = renderToStaticMarkup(
      <AssistantMarkdown
        content="Before the tool."
        toolSlots={{
          'slot-0': {
            offset: 16,
            node: <span data-slot="tool">Tool result</span>,
          },
        }}
      />,
    );
    expect(html).toContain('data-slot="tool"');
    expect(html).toContain('Tool result');
    expect(html).toContain('Before the tool.');
  });
});
