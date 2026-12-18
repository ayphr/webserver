import type {
  CreditsCheckoutPayload,
  CreditsMePayload,
  CreditTransactionsPayload,
  CreditTransactionsQuery,
} from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createCreditsApi(client: RequestClient) {
  return {
    async me() {
      const response = await client.requestJson<CreditsMePayload>(apiPath(API_PATHS.getCreditsMe));
      return response.credits;
    },
    async transactions(query: CreditTransactionsQuery = {}) {
      const params = new URLSearchParams();
      if (query.window) params.set('window', query.window);
      if (query.kind && query.kind !== 'all') params.set('kind', query.kind);
      if (query.q?.trim()) params.set('q', query.q.trim());
      if (query.page) params.set('page', String(query.page));
      if (query.limit) params.set('limit', String(query.limit));
      const qs = params.toString();
      const url = qs ? `${apiPath(API_PATHS.getCreditsTransactions)}?${qs}` : apiPath(API_PATHS.getCreditsTransactions);
      return client.requestJson<CreditTransactionsPayload>(url);
    },
    async checkout(credits: number) {
      const response = await client.requestJson<CreditsCheckoutPayload>(apiPath(API_PATHS.postCreditsCheckout), {
        method: 'POST',
        body: { credits },
      });
      return response.url;
    },
  };
}
