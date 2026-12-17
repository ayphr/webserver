import type {
  AssistantAttachment,
  AssistantAutomation,
  AssistantAutomationDelivery,
  AssistantAutomationInterval,
  AssistantAutomationPayload,
  AssistantChat,
  AssistantMemoriesPayload,
  AssistantMessageFeedback,
  AssistantMode,
  AssistantPreferences,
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
    async updatePreferences(patch: Partial<AssistantPreferences>): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.patchAssistantPreferences),
        { method: 'PATCH', body: patch },
      );
      return response.state;
    },
    async updateSelection(selection: {
      activeChatId?: string | null;
      activeFolderId?: string | null;
      activeMode?: AssistantMode;
    }): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.patchAssistantSelection),
        { method: 'PATCH', body: selection },
      );
      return response.state;
    },
    async createFolder(input: { id?: string; name: string }): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.postAssistantFolders),
        { method: 'POST', body: input },
      );
      return response.state;
    },
    async renameFolder(id: string, name: string): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.patchAssistantFoldersId, { id }),
        { method: 'PATCH', body: { name } },
      );
      return response.state;
    },
    async deleteFolder(id: string): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.deleteAssistantFoldersId, { id }),
        { method: 'DELETE' },
      );
      return response.state;
    },
    async reorderFolders(fromId: string, toId: string): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.postAssistantFoldersReorder),
        { method: 'POST', body: { fromId, toId } },
      );
      return response.state;
    },
    async createChat(input: {
      id?: string;
      title?: string;
      folderId: string | null;
      mode: AssistantMode;
    }): Promise<{ state: AssistantState; chat: AssistantChat }> {
      return client.requestJson<{ state: AssistantState; chat: AssistantChat }>(
        apiPath(API_PATHS.postAssistantChats),
        { method: 'POST', body: input },
      );
    },
    async renameChat(id: string, title: string): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.patchAssistantChatsId, { id }),
        { method: 'PATCH', body: { title } },
      );
      return response.state;
    },
    async moveChat(id: string, folderId: string | null, targetIndex: number): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.postAssistantChatsIdMove, { id }),
        { method: 'POST', body: { folderId, targetIndex } },
      );
      return response.state;
    },
    async setMessageFeedback(
      chatId: string,
      messageId: number,
      feedback: AssistantMessageFeedback,
    ): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.patchAssistantChatsIdMessagesMessageIdFeedback, {
          id: chatId,
          messageId: String(messageId),
        }),
        { method: 'PATCH', body: { feedback } },
      );
      return response.state;
    },
    async undoChatMessages(chatId: string, fromMessageId: number): Promise<AssistantState> {
      const response = await client.requestJson<AssistantStatePayload>(
        apiPath(API_PATHS.postAssistantChatsIdUndo, { id: chatId }),
        { method: 'POST', body: { fromMessageId } },
      );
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
