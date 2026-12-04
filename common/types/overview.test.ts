import { describe, expect, it } from 'bun:test';
import {
  createDefaultOverviewLayout,
  OVERVIEW_COMPONENT_TYPES,
  parseOverviewLayout,
} from './overview';

describe('overview layouts', () => {
  it('creates a validated default layout with every component type', () => {
    const layout = createDefaultOverviewLayout();
    expect(parseOverviewLayout(layout)).toEqual(layout);
    expect(new Set(layout.components.map((component) => component.type))).toEqual(
      new Set(OVERVIEW_COMPONENT_TYPES),
    );
  });

  it('rejects unknown types, duplicate ids, and layouts outside the supported size', () => {
    expect(() =>
      parseOverviewLayout({ version: 1, components: [{ id: 'x', type: 'html' }] }),
    ).toThrow('unsupported component type');
    expect(() =>
      parseOverviewLayout({
        version: 1,
        components: [
          { id: 'summary', type: 'summary' },
          { id: 'summary', type: 'fleet' },
        ],
      }),
    ).toThrow('unique id');
    expect(() => parseOverviewLayout({ version: 1, components: [] })).toThrow('between 1 and 12');
  });

  it('rejects unrecognized fields and invalid titles instead of persisting arbitrary JSON', () => {
    expect(() =>
      parseOverviewLayout({
        version: 1,
        components: [{ id: 'custom', type: 'summary', markup: '<script />' }],
      }),
    ).toThrow('unsupported fields');
    expect(() =>
      parseOverviewLayout({
        version: 1,
        components: [{ id: 'custom', type: 'summary', title: '   ' }],
      }),
    ).toThrow('title must be');
  });
});
