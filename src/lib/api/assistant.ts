import type {
  AssistantAttachment,
  AssistantAutomation,
  AssistantAutomationDelivery,
  AssistantAutomationInterval,
  AssistantAutomationPayload,
  AssistantMemoriesPayload,
  AssistantState,
  AssistantStatePayload,
} from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createAssistantApi(client: RequestClient) {
  return {
    async getState(): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(apiPath(API_PATHS.getAssistant));
      return response.state;
    },
    async saveState(state: AssistantState): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(apiPath(API_PATHS.putAssistant), {
        method: 'PUT',
        body: { state },
      });
      return response.state;
    },
    async deleteChat(chatId: string): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.deleteAssistantChatsId, { id: chatId }),
        { method: 'DELETE' },
      );
      return response.state;
    },
    async uploadAttachments(files: File[]): Promise<AssistantAttachment[]> {
      const form = new FormData();
      for (const file of files) form.append('files', file);
      const response = await client.requestJson<{ attachments: AssistantAttachment[] }>(
        '/api/v1/assistant/attachments',
        { method: 'POST', body: form },
      );
      return response.attachments;
    },
    async getMemories(query: { page?: number; pageSize?: number } = {}): Promise<AssistantMemoriesPayload> {
      const params = new URLSearchParams();
      if (query.page) params.set('page', String(query.page));
      if (query.pageSize) params.set('pageSize', String(query.pageSize));
      const qs = params.toString();
      return client.requestJson<AssistantMemoriesPayload>(
        `/api/v1/assistant/memories${qs ? `?${qs}` : ''}`,
      );
    },
    async deleteMemory(id: string): Promise<void> {
      await client.requestJson(`/api/v1/assistant/memories/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    async getAutomations(): Promise<AssistantAutomationPayload> {
      return client.requestJson<AssistantAutomationPayload>(API_PATHS.getAssistantAutomations);
    },
    async createAutomation(input: {
      title?: string;
      prompt: string;
      intervalMinutes: AssistantAutomationInterval;
      delivery: AssistantAutomationDelivery;
    }): Promise<AssistantAutomation> {
      const response = await client.requestJson<{ automation: AssistantAutomation }>(
        API_PATHS.postAssistantAutomations,
        { method: 'POST', body: input },
      );
      return response.automation;
    },
    async updateAutomation(id: string, changes: Partial<Pick<
      AssistantAutomation,
      'title' | 'prompt' | 'intervalMinutes' | 'delivery' | 'enabled'
    >>): Promise<AssistantAutomation> {
      const response = await client.requestJson<{ automation: AssistantAutomation }>(
        apiPath(API_PATHS.patchAssistantAutomationsId, { id }),
        { method: 'PATCH', body: changes },
      );
      return response.automation;
    },
    async deleteAutomation(id: string): Promise<void> {
      await client.requestJson(apiPath(API_PATHS.deleteAssistantAutomationsId, { id }), {
        method: 'DELETE',
      });
    },
    async runAutomationNow(id: string): Promise<void> {
      await client.requestJson(apiPath(API_PATHS.postAssistantAutomationsIdRun, { id }), {
        method: 'POST',
      });
    },
    async getSuggestion(): Promise<string | null> {
      const response = await client.requestJson<{ suggestion: string | null }>('/api/v1/assistant/suggestion');
      return response.suggestion;
    },
  };
}
