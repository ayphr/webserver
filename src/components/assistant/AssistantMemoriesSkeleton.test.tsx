import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AssistantMemoriesLoadingStatus, AssistantMemoriesSkeleton } from './AssistantMemoriesSkeleton';

describe('AssistantMemoriesSkeleton', () => {
  it('renders a centered skeleton with five fake cards and no live status', () => {
    const html = renderToStaticMarkup(<AssistantMemoriesSkeleton />);

    expect(html).toContain('class="assistant-memories"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('>Memories<');
    expect(html).toContain('assistant-memories__body--centered');
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain('Loading memories…');
    expect(html.match(/assistant-memories__skeleton-item/g)).toHaveLength(5);
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(1);
  });
});

describe('AssistantMemoriesLoadingStatus', () => {
  it('renders one polite live status while loading', () => {
    const html = renderToStaticMarkup(<AssistantMemoriesLoadingStatus loading />);

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain('class="sr-only">Loading memories…');
  });

  it('clears the status text when loading finishes', () => {
    const html = renderToStaticMarkup(<AssistantMemoriesLoadingStatus loading={false} />);

    expect(html).toContain('role="status"');
    expect(html).not.toContain('Loading memories…');
  });
});
