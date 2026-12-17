import type { PolicyCatalogResponse } from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createPoliciesApi(client: RequestClient) {
  return {
    getAll(): Promise<PolicyCatalogResponse> {
      return client.requestJson<PolicyCatalogResponse>(apiPath(API_PATHS.getPolicies), { auth: false });
    },
  };
}
