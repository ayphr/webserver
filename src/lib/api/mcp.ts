import type {
  OAuthConsentApprovePayload,
  OAuthConsentApproveRequest,
  OAuthConsentDetailsPayload,
  TeamMcpSettingsPayload,
  TeamMcpSettingsUpdateRequest,
} from '@common';
import type { RequestClient } from './client';
import { API_PATHS, apiPath } from './generated/routes';

export function createMcpApi(client: RequestClient) {
  return {
    async getTeamSettings() {
      return client.requestJson<TeamMcpSettingsPayload>(apiPath(API_PATHS.getTeamMcp));
    },
    async updateTeamSettings(input: TeamMcpSettingsUpdateRequest) {
      return client.requestJson<TeamMcpSettingsPayload>(apiPath(API_PATHS.patchTeamMcp), {
        method: 'PATCH',
        body: input,
      });
    },
    async revokeGrant(id: string) {
      return client.requestJson<{ revoked: boolean }>(apiPath(API_PATHS.deleteTeamMcpGrantsId, { id }), {
        method: 'DELETE',
      });
    },
    async revokeAllGrants() {
      return client.requestJson<{ revokedCount: number }>(apiPath(API_PATHS.deleteTeamMcpGrants), {
        method: 'DELETE',
      });
    },
    async getConsentDetails(params: URLSearchParams) {
      return client.requestJson<OAuthConsentDetailsPayload>(
        apiPath(API_PATHS.getOauthConsent, {}, params.toString()),
      );
    },
    async approveConsent(input: OAuthConsentApproveRequest) {
      return client.requestJson<OAuthConsentApprovePayload>(apiPath(API_PATHS.postOauthConsent), {
        method: 'POST',
        body: input,
      });
    },
  };
}
