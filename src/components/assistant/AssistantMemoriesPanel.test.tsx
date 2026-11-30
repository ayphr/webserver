import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AssistantMemoriesPanel } from './AssistantMemoriesPanel';

describe('AssistantMemoriesPanel', () => {
  it('uses the shared skeleton while memories load', () => {
    const html = renderToStaticMarkup(<AssistantMemoriesPanel />);

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
    expect(html.match(/assistant-memories__skeleton-item/g)).toHaveLength(5);
    expect(html).not.toContain('Loading memories…</div>');
  });
});
