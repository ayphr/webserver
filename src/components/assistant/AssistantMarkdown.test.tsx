import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatAssistantDateTime, parseDateTimeAttrs } from './assistantDateTime';
import { MARKDOWN_COMPONENTS } from './assistantMarkdownComponents';
import { Anchor, DateTimeBadge, Paragraph, Pre } from './assistantMarkdownRenderers';
import { AssistantMarkdown } from './AssistantMarkdown';

describe('assistant markdown rendering', () => {
  it('keeps ReactMarkdown component types stable across renders', () => {
    expect(MARKDOWN_COMPONENTS.a).toBe(Anchor);
    expect(MARKDOWN_COMPONENTS.p).toBe(Paragraph);
    expect(MARKDOWN_COMPONENTS.pre).toBe(Pre);
    expect((MARKDOWN_COMPONENTS as Record<string, unknown>)['ayphr-datetime']).toBe(DateTimeBadge);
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

  it('parses valid ::dt directives and rejects empty ones', () => {
    expect(parseDateTimeAttrs('date="2026-12-17" time="15:00" tz="UTC"')).toEqual({
      date: '2026-12-17',
      time: '15:00',
      tz: 'UTC',
    });
    expect(parseDateTimeAttrs('date="2026-12-17" tz="Australia/Sydney"')).toEqual({
      date: '2026-12-17',
      tz: 'Australia/Sydney',
    });
    expect(parseDateTimeAttrs('time="09:30" tz="UTC"')).toEqual({
      time: '09:30',
      tz: 'UTC',
    });
    expect(parseDateTimeAttrs('tz="UTC"')).toBeNull();
  });

  it('formats date-time directives into the requested timezone', () => {
    const formatted = formatAssistantDateTime(
      { date: '2026-12-17', time: '00:00', tz: 'UTC' },
      { locale: 'en-US', timeZone: 'Australia/Sydney' },
    );
    expect(formatted).not.toBeNull();
    expect(formatted?.text).toContain('Dec 17, 2026');
    expect(formatted?.text).toContain('11:00');
    expect(formatted?.text).not.toContain('GMT');
    expect(formatted?.text).not.toContain('AEDT');
  });

  it('renders ::dt directives as clickable DateTimeChip buttons without a title attribute', () => {
    const html = renderToStaticMarkup(
      <AssistantMarkdown
        content={'Updated ::dt{date="2026-12-17" time="09:30" tz="UTC"} — example `::dt{date="2026-12-17" tz="UTC"}`'}
      />,
    );
    expect(html).toContain('class="dt-chip dt-chip--inline assistant-datetime"');
    expect(html).toContain('<time dateTime="2026-12-17T09:30:00.000Z">');
    expect(html).not.toContain('title=');
    expect(html).toContain('<code>::dt{date=&quot;2026-12-17&quot; tz=&quot;UTC&quot;}</code>');
  });
});
