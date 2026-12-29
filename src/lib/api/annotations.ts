import type {
  CreateGraphAnnotationInput,
  GraphAnnotationListPayload,
  GraphAnnotationListQuery,
  GraphAnnotationPayload,
  UpdateGraphAnnotationInput,
} from '@common';
import type { RequestClient } from './client';

export function createAnnotationsApi(client: RequestClient) {
  return {
    async list(query: GraphAnnotationListQuery) {
      const qs = new URLSearchParams({
        scopeType: query.scopeType,
        scopeId: query.scopeId,
        from: query.from,
        to: query.to,
      });
      if (query.metricKey) qs.set('metricKey', query.metricKey);
      if (query.includeEvents === false) qs.set('includeEvents', 'false');
      const res = await client.requestJson<GraphAnnotationListPayload>(
        `/api/v1/annotations?${qs.toString()}`,
      );
      return res.annotations;
    },
    async create(input: CreateGraphAnnotationInput) {
      const res = await client.requestJson<GraphAnnotationPayload>('/api/v1/annotations', {
        method: 'POST',
        body: input,
      });
      return res.annotation;
    },
    async update(id: string, input: UpdateGraphAnnotationInput) {
      const res = await client.requestJson<GraphAnnotationPayload>(
        `/api/v1/annotations/${encodeURIComponent(id)}`,
        { method: 'PATCH', body: input },
      );
      return res.annotation;
    },
    async remove(id: string) {
      await client.requestJson(`/api/v1/annotations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
  };
}
