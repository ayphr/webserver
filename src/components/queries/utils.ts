import {
  createDefaultQueryRange,
  DEFAULT_SQL_QUERY,
  type QueryDraft,
} from '@common';

export function createQueryDraft(serials: number[] = []): QueryDraft {
  return {
    type: 'standard',
    query: DEFAULT_SQL_QUERY,
    context: { serials: [...serials] },
    range: createDefaultQueryRange(),
  };
}
