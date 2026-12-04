import { API_PATHS, apiPath } from './generated/routes';
import type { RequestClient } from './client';

export type ChillOAuthScope = 'chill.save.read' | 'chill.save.write';

export type ChillAuthorizationRequest = {
  client: 'Chill';
  scopes: ChillOAuthScope[];
  account: { username: string };
};

export function createOAuthApi(client: RequestClient) {
  return {
    getChillAuthorizationRequest(requestId: string) {
      const query = new URLSearchParams({ request_id: requestId });
      return client.requestJson<ChillAuthorizationRequest>(
        apiPath(API_PATHS.getOauthAuthorize, {}, query),
      );
    },
    respondToChillAuthorization(input: { request_id: string; approve: boolean }) {
      return client.requestJson<{ redirect_uri: string }>(
        apiPath(API_PATHS.postOauthAuthorize),
        { method: 'POST', body: input },
      );
    },
  };
}
