import type { CreditsCheckoutPayload, CreditsMePayload, CreditTransactionsPayload } from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createCreditsApi(client: RequestClient) {
  return {
    async me() {
      const response = await client.requestJson<CreditsMePayload>(apiPath(API_PATHS.getCreditsMe));
      return response.credits;
    },
    async transactions(limit = 50) {
      const response = await client.requestJson<CreditTransactionsPayload>(
        `${apiPath(API_PATHS.getCreditsTransactions)}?limit=${encodeURIComponent(String(limit))}`,
      );
      return response.transactions;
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
