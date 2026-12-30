export type McpScope = 'mcp:read' | 'mcp:write' | 'offline_access';

export const MCP_SCOPES: readonly McpScope[] = ['mcp:read', 'mcp:write', 'offline_access'];

export type TeamMcpConfig = {
  enabled: boolean;
  /** Rotatable opaque URL segment so rotating invalidates old MCP endpoints immediately. */
  urlKey: string;
  allowWrites: boolean;
  enabledAt?: Date;
  enabledByUuid?: string;
};

export type OAuthGrantSummary = {
  id: string;
  clientId: string;
  clientName: string;
  userUuid: string;
  username: string;
  teamId: string;
  scopes: string[];
  createdAt: Date;
  lastUsedAt?: Date;
  accessExpiresAt: Date;
};

export type TeamMcpSettingsPayload = {
  supported: boolean;
  enabled: boolean;
  urlKey: string | null;
  url: string | null;
  allowWrites: boolean;
  canManage: boolean;
  grants: OAuthGrantSummary[];
};

export type TeamMcpSettingsUpdateRequest = {
  enabled?: boolean;
  allowWrites?: boolean;
  rotateUrl?: boolean;
};

export type OAuthConsentDetailsPayload = {
  clientId: string;
  clientName: string;
  teamId: string;
  teamName: string;
  urlKey: string;
  redirectUri: string;
  requestedScopes: string[];
  allowWrites: boolean;
  currentRole: string;
};

export type OAuthConsentApproveRequest = {
  clientId: string;
  redirectUri: string;
  state: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  teamId: string;
  resource?: string;
};

export type OAuthConsentApprovePayload = {
  redirectTo: string;
};
