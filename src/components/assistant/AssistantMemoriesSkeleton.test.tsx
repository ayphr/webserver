import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AssistantMemoriesSkeleton } from './AssistantMemoriesSkeleton';

describe('AssistantMemoriesSkeleton', () => {
  it('renders a centered accessible skeleton with five fake cards', () => {
    const html = renderToStaticMarkup(<AssistantMemoriesSkeleton />);

    expect(html).toContain('class="assistant-memories"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('>Memories<');
    expect(html).toContain('assistant-memories__body--centered');
    expect(html).toContain('role="status"');
    expect(html).toContain('class="sr-only">Loading memories…');
    expect(html.match(/assistant-memories__skeleton-item/g)).toHaveLength(5);
    expect(html).not.toContain('Loading memories…</div>');
  });
});
