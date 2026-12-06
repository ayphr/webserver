export const OVERVIEW_COMPONENT_TYPES = [
  'summary',
  'fleet',
  'activity',
  'devices',
  'credits',
  'plan',
  'locations',
  'invites',
] as const;

export type OverviewComponentType = (typeof OVERVIEW_COMPONENT_TYPES)[number];
export type OverviewComponentWidth = 'standard' | 'wide';

export type OverviewComponent = {
  id: string;
  type: OverviewComponentType;
  title?: string;
  width?: OverviewComponentWidth;
};

export type OverviewLayout = {
  version: 1;
  components: OverviewComponent[];
};

export const createDefaultOverviewLayout = (): OverviewLayout => ({
  version: 1,
  components: [
    { id: 'summary', type: 'summary', width: 'wide' },
    { id: 'activity', type: 'activity' },
    { id: 'devices', type: 'devices', width: 'wide' },
  ],
});

export function parseOverviewLayout(value: unknown): OverviewLayout {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.components)) {
    throw new Error('layout must have version 1 and a components array');
  }
  if (value.components.length < 1 || value.components.length > 12) {
    throw new Error('layout needs between 1 and 12 components');
  }

  const ids = new Set<string>();
  const components = value.components.map((raw, index): OverviewComponent => {
    if (!isRecord(raw)) throw new Error(`components[${index}] must be an object`);
    if (Object.keys(raw).some((key) => !['id', 'type', 'title', 'width'].includes(key))) {
      throw new Error(`components[${index}] has unsupported fields`);
    }

    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id || id.length > 80 || ids.has(id)) {
      throw new Error(`components[${index}] needs a unique id of at most 80 characters`);
    }
    ids.add(id);

    if (
      typeof raw.type !== 'string' ||
      !(OVERVIEW_COMPONENT_TYPES as readonly string[]).includes(raw.type)
    ) {
      throw new Error(`components[${index}] has an unsupported component type`);
    }

    const title = raw.title;
    if (title !== undefined && (typeof title !== 'string' || title.trim().length === 0 || title.trim().length > 60)) {
      throw new Error(`components[${index}] title must be between 1 and 60 characters`);
    }
    const width = raw.width;
    if (width !== undefined && width !== 'standard' && width !== 'wide') {
      throw new Error(`components[${index}] width must be standard or wide`);
    }

    return {
      id,
      type: raw.type as OverviewComponentType,
      ...(typeof title === 'string' ? { title: title.trim() } : {}),
      ...(width === 'standard' || width === 'wide' ? { width } : {}),
    };
  });

  return { version: 1, components };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
