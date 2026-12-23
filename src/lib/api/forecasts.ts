import type {
  SavedForecastCreateInput,
  SavedForecastListPayload,
  SavedForecastPayload,
} from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createForecastsApi(client: RequestClient) {
  return {
    async listMine() {
      const response = await client.requestJson<SavedForecastListPayload>(apiPath(API_PATHS.getForecasts));
      return response.forecasts;
    },
    async create(input: SavedForecastCreateInput) {
      const response = await client.requestJson<SavedForecastPayload>(apiPath(API_PATHS.postForecasts), {
        method: 'POST',
        body: input,
      });
      return response.forecast;
    },
    async remove(id: string) {
      await client.requestJson(apiPath(API_PATHS.deleteForecastsId, { id }), {
        method: 'DELETE',
      });
    },
  };
}
