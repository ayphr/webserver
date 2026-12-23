import type {
  ForecastPresetCreateInput,
  ForecastPresetListPayload,
  ForecastPresetPayload,
  ForecastThresholdRuleCreateInput,
  ForecastThresholdRuleListPayload,
  ForecastThresholdRulePayload,
  SavedForecastCreateInput,
  SavedForecastListPayload,
  SavedForecastPayload,
  SavedForecastSummary,
  SavedForecastSummaryPayload,
  SavedForecastUpdateInput,
} from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createForecastsApi(client: RequestClient) {
  return {
    async listMine() {
      const response = await client.requestJson<SavedForecastListPayload>(apiPath(API_PATHS.getForecasts));
      return response.forecasts;
    },
    async get(id: string) {
      const response = await client.requestJson<SavedForecastPayload>(apiPath(API_PATHS.getForecastsId, { id }));
      return response.forecast;
    },
    async create(input: SavedForecastCreateInput) {
      const response = await client.requestJson<SavedForecastPayload & { summary?: SavedForecastSummary }>(
        apiPath(API_PATHS.postForecasts),
        {
          method: 'POST',
          body: input,
        },
      );
      return response;
    },
    async update(id: string, input: SavedForecastUpdateInput) {
      const response = await client.requestJson<SavedForecastSummaryPayload>(
        apiPath(API_PATHS.patchForecastsId, { id }),
        {
          method: 'PATCH',
          body: input,
        },
      );
      return response.forecast;
    },
    async remove(id: string) {
      await client.requestJson(apiPath(API_PATHS.deleteForecastsId, { id }), {
        method: 'DELETE',
      });
    },

    /* Presets */
    async listPresets() {
      const response = await client.requestJson<ForecastPresetListPayload>(
        apiPath(API_PATHS.getForecastsPresets),
      );
      return response.presets;
    },
    async createPreset(input: ForecastPresetCreateInput) {
      const response = await client.requestJson<ForecastPresetPayload>(
        apiPath(API_PATHS.postForecastsPresets),
        {
          method: 'POST',
          body: input,
        },
      );
      return response.preset;
    },
    async removePreset(id: string) {
      await client.requestJson(apiPath(API_PATHS.deleteForecastsPresetsId, { id }), {
        method: 'DELETE',
      });
    },

    /* Threshold rules */
    async listRules() {
      const response = await client.requestJson<ForecastThresholdRuleListPayload>(
        apiPath(API_PATHS.getForecastsRules),
      );
      return response.rules;
    },
    async createRule(input: ForecastThresholdRuleCreateInput) {
      const response = await client.requestJson<ForecastThresholdRulePayload>(
        apiPath(API_PATHS.postForecastsRules),
        {
          method: 'POST',
          body: input,
        },
      );
      return response.rule;
    },
    async removeRule(id: string) {
      await client.requestJson(apiPath(API_PATHS.deleteForecastsRulesId, { id }), {
        method: 'DELETE',
      });
    },
  };
}
