import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { NotificationMarkdown } from './NotificationMarkdown';

describe('notification Markdown', () => {
  it('formats Markdown and skips embedded HTML', () => {
    const markup = renderToStaticMarkup(
      <NotificationMarkdown content={'**Device status**\n\n- Kitchen is stable.\n\n<script>alert(1)</script>'} />,
    );

    expect(markup).toContain('<strong>Device status</strong>');
    expect(markup).toContain('<ul>');
    expect(markup).not.toContain('<script>');
  });
});
