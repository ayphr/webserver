import type { AssistantAttachment, AssistantMemory, AssistantState, AssistantStatePayload } from '@common';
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
    async getMemories(): Promise<AssistantMemory[]> {
      const response = await client.requestJson<{ memories: AssistantMemory[] }>('/api/v1/assistant/memories');
      return response.memories;
    },
    async deleteMemory(id: string): Promise<void> {
      await client.requestJson(`/api/v1/assistant/memories/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    async getSuggestion(): Promise<string | null> {
      const response = await client.requestJson<{ suggestion: string | null }>('/api/v1/assistant/suggestion');
      return response.suggestion;
    },
  };
}
