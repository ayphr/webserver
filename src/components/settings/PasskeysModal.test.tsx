import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { PasskeyRow } from './PasskeysModal';

describe('PasskeyRow', () => {
  test('shows the name, sync badge, and last-used time', () => {
    const html = renderToStaticMarkup(
      <PasskeyRow
        passkey={{
          id: 'cred-1',
          name: 'My Mac',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          lastUsedAt: new Date('2026-01-02T00:00:00.000Z'),
          deviceType: 'multiDevice',
          backedUp: true,
        }}
        disabled={false}
        onRename={() => {}}
        onRemove={() => {}}
      />,
    );

    expect(html).toContain('My Mac');
    expect(html).toContain('Synced');
    expect(html).toContain('Last used');
    expect(html).toContain('Rename');
    expect(html).toContain('Remove');
  });
});
