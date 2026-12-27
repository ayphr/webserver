import type {
  AutomatedReport,
  CreateAutomatedReportInput,
  UpdateAutomatedReportInput,
} from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export type ReportsListResponse = {
  reports: AutomatedReport[];
  maxReports: number;
};

export function createReportsApi(client: RequestClient) {
  return {
    async list(): Promise<ReportsListResponse> {
      return client.requestJson<ReportsListResponse>(apiPath(API_PATHS.getReports));
    },
    async create(input: CreateAutomatedReportInput): Promise<AutomatedReport> {
      const res = await client.requestJson<{ report: AutomatedReport }>(apiPath(API_PATHS.postReports), {
        method: 'POST',
        body: input,
      });
      return res.report;
    },
    async update(id: string, input: UpdateAutomatedReportInput): Promise<AutomatedReport> {
      const res = await client.requestJson<{ report: AutomatedReport }>(
        apiPath(API_PATHS.patchReportsId, { id }),
        { method: 'PATCH', body: input },
      );
      return res.report;
    },
    async remove(id: string): Promise<void> {
      await client.requestJson(apiPath(API_PATHS.deleteReportsId, { id }), { method: 'DELETE' });
    },
    async sendNow(id: string): Promise<void> {
      await client.requestJson(apiPath(API_PATHS.postReportsIdSendNow, { id }), { method: 'POST' });
    },
    async fetchPreviewBlob(id: string): Promise<Blob> {
      return client.requestBlob(apiPath(API_PATHS.getReportsIdPreview, { id }), { method: 'GET' });
    },
  };
}
