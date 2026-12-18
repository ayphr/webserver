import type { SettingsNamespace, UserSettings, UserSettingsPatch } from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createSettingsApi(client: RequestClient) {
  return {
    async getAll(): Promise<UserSettings> {
      return client.requestJson<UserSettings>(apiPath(API_PATHS.getSettings));
    },
    async patch(patch: UserSettingsPatch): Promise<UserSettings> {
      return client.requestJson<UserSettings>(apiPath(API_PATHS.patchSettings), {
        method: 'PATCH',
        body: patch,
      });
    },
    async getNamespace<K extends SettingsNamespace>(namespace: K): Promise<UserSettings[K]> {
      return client.requestJson<UserSettings[K]>(
        apiPath(API_PATHS.getSettingsByNamespace, { namespace }),
      );
    },
    async patchNamespace<K extends SettingsNamespace>(
      namespace: K,
      patch: NonNullable<UserSettingsPatch[K]>,
    ): Promise<UserSettings[K]> {
      return client.requestJson<UserSettings[K]>(
        apiPath(API_PATHS.patchSettingsByNamespace, { namespace }),
        { method: 'PATCH', body: patch },
      );
    },
  };
}
