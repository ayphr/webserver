import type {
  QueryAssistRequest,
  QueryAssistResponse,
  SavedQueryCreateInput,
  SavedQueryListPayload,
  SavedQueryPayload,
} from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createQueriesApi(client: RequestClient) {
  return {
    /** Asks Iris to author a validated SQL query from a plain-language request. */
    async assist(input: QueryAssistRequest) {
      return client.requestJson<QueryAssistResponse>(apiPath(API_PATHS.postQueriesAssist), {
        method: 'POST',
        body: input,
      });
    },

    /** Lists saved SQL queries shared across the current team workspace. */
    async listSaved() {
      const response = await client.requestJson<SavedQueryListPayload>(
        apiPath(API_PATHS.getQueriesSaved),
      );
      return response.queries;
    },

    /** Saves a SQL query to the current team workspace. */
    async createSaved(input: SavedQueryCreateInput) {
      const response = await client.requestJson<SavedQueryPayload>(
        apiPath(API_PATHS.postQueriesSaved),
        {
          method: 'POST',
          body: input,
        },
      );
      return response.query;
    },

    /** Deletes a saved SQL query from the current team workspace. */
    async removeSaved(id: string) {
      await client.requestJson(apiPath(API_PATHS.deleteQueriesSavedId, { id }), {
        method: 'DELETE',
      });
    },
  };
}
