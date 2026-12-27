import type {
  IntegrationListPayload,
  IntegrationPayload,
  IntegrationCreateRequest,
  IntegrationUpdateRequest,
  IntegrationTestPayload,
  SmsSendCodePayload,
  SmsUsageSummary,
} from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createIntegrationsApi(client: RequestClient) {
  return {
    async listMine() {
      const response = await client.requestJson<IntegrationListPayload>(apiPath(API_PATHS.getIntegrations));
      return response.integrations;
    },
    async listMineWithUsage() {
      return await client.requestJson<IntegrationListPayload>(apiPath(API_PATHS.getIntegrations));
    },
    async getSmsUsage() {
      const response = await client.requestJson<{ smsUsage: SmsUsageSummary }>(apiPath(API_PATHS.getIntegrationsSmsUsage));
      return response.smsUsage;
    },
    async create(input: IntegrationCreateRequest) {
      const response = await client.requestJson<IntegrationPayload>(apiPath(API_PATHS.postIntegrations), {
        method: 'POST',
        body: input,
      });
      return response.integration;
    },
    async get(id: string) {
      const response = await client.requestJson<IntegrationPayload>(apiPath(API_PATHS.getIntegrationsId, { id: id }));
      return response.integration;
    },
    async update(id: string, input: IntegrationUpdateRequest) {
      const response = await client.requestJson<IntegrationPayload>(apiPath(API_PATHS.patchIntegrationsId, { id: id }), {
        method: 'PATCH',
        body: input,
      });
      return response.integration;
    },
    async remove(id: string) {
      await client.requestJson(apiPath(API_PATHS.deleteIntegrationsId, { id: id }), {
        method: 'DELETE',
      });
    },
    async test(id: string) {
      const response = await client.requestJson<IntegrationTestPayload>(apiPath(API_PATHS.postIntegrationsIdTest, { id: id }), {
        method: 'POST',
      });
      return response;
    },
    async sendSmsCode(id: string) {
      return await client.requestJson<SmsSendCodePayload>(apiPath(API_PATHS.postIntegrationsIdSmsSendCode, { id: id }), {
        method: 'POST',
      });
    },
    async verifySmsCode(id: string, code: string) {
      const response = await client.requestJson<IntegrationPayload>(apiPath(API_PATHS.postIntegrationsIdSmsVerify, { id: id }), {
        method: 'POST',
        body: { code },
      });
      return response.integration;
    },
  };
}
