import { randomBytes, randomUUID } from 'node:crypto';
import type { OAuthGrantSummary } from '@common';
import { hashToken } from '../tokens';
import {
  getCollection,
  normalizeDateValues,
  trackMongoOperation,
  OAUTH_CLIENTS_COLLECTION,
  OAUTH_AUTH_CODES_COLLECTION,
  OAUTH_GRANTS_COLLECTION,
} from './internal';

export type OAuthClientDocument = {
  clientId: string;
  clientSecretHash?: string;
  clientName: string;
  redirectUris: string[];
  grantTypes: string[];
  responseTypes: string[];
  tokenEndpointAuthMethod: 'none' | 'client_secret_basic' | 'client_secret_post';
  createdAt: Date;
};

export type OAuthAuthCodeDocument = {
  codeHash: string;
  clientId: string;
  userUuid: string;
  teamId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  resource?: string;
  createdAt: Date;
  expiresAt: Date;
};

export type OAuthGrantDocument = {
  id: string;
  clientId: string;
  clientName: string;
  userUuid: string;
  teamId: string;
  scope: string;
  accessTokenHash: string;
  refreshTokenHash: string;
  previousRefreshTokenHash?: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  lastUsedAt?: Date;
  createdAt: Date;
  revokedAt?: Date;
};

export const OAUTH_ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
export const OAUTH_REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 3600; // 30 days
export const OAUTH_AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export async function createOAuthClient(input: {
  clientName: string;
  redirectUris: string[];
  grantTypes: string[];
  responseTypes: string[];
  tokenEndpointAuthMethod: 'none' | 'client_secret_basic' | 'client_secret_post';
}): Promise<{ client: OAuthClientDocument; clientSecret?: string }> {
  const clientId = `ayphr_${randomBytes(16).toString('base64url')}`;
  const isConfidential = input.tokenEndpointAuthMethod !== 'none';
  const clientSecret = isConfidential ? `ays_${randomBytes(24).toString('base64url')}` : undefined;
  const client: OAuthClientDocument = {
    clientId,
    ...(clientSecret ? { clientSecretHash: hashToken(clientSecret) } : {}),
    clientName: input.clientName.trim() || 'MCP Client',
    redirectUris: input.redirectUris,
    grantTypes: input.grantTypes,
    responseTypes: input.responseTypes,
    tokenEndpointAuthMethod: input.tokenEndpointAuthMethod,
    createdAt: new Date(),
  };

  const col = await getCollection('oauthClients');
  trackMongoOperation('insertOne', OAUTH_CLIENTS_COLLECTION);
  await col.insertOne(normalizeDateValues(client));
  return { client, clientSecret };
}

export async function getOAuthClientById(clientId: string): Promise<OAuthClientDocument | null> {
  if (!clientId) return null;
  const col = await getCollection('oauthClients');
  trackMongoOperation('findOne', OAUTH_CLIENTS_COLLECTION);
  return col.findOne({ clientId });
}

export async function createOAuthAuthCode(input: {
  clientId: string;
  userUuid: string;
  teamId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  resource?: string;
}): Promise<string> {
  const rawCode = randomBytes(24).toString('base64url');
  const now = new Date();
  const doc: OAuthAuthCodeDocument = {
    codeHash: hashToken(rawCode),
    clientId: input.clientId,
    userUuid: input.userUuid,
    teamId: input.teamId,
    redirectUri: input.redirectUri,
    scope: input.scope,
    codeChallenge: input.codeChallenge,
    codeChallengeMethod: input.codeChallengeMethod,
    ...(input.resource ? { resource: input.resource } : {}),
    createdAt: now,
    expiresAt: new Date(now.getTime() + OAUTH_AUTH_CODE_TTL_MS),
  };

  const col = await getCollection('oauthAuthCodes');
  trackMongoOperation('insertOne', OAUTH_AUTH_CODES_COLLECTION);
  await col.insertOne(normalizeDateValues(doc));
  return rawCode;
}

export async function consumeOAuthAuthCode(rawCode: string): Promise<OAuthAuthCodeDocument | null> {
  if (!rawCode) return null;
  const col = await getCollection('oauthAuthCodes');
  trackMongoOperation('findOneAndDelete', OAUTH_AUTH_CODES_COLLECTION);
  const result = await col.findOneAndDelete({
    codeHash: hashToken(rawCode),
    expiresAt: { $gt: new Date() },
  });
  return result ?? null;
}

export async function createOAuthGrant(input: {
  clientId: string;
  clientName: string;
  userUuid: string;
  teamId: string;
  scope: string;
}): Promise<{ grant: OAuthGrantDocument; accessToken: string; refreshToken: string }> {
  const now = new Date();
  const accessToken = `aymcp_${randomBytes(32).toString('base64url')}`;
  const refreshToken = `aymcr_${randomBytes(32).toString('base64url')}`;
  const grant: OAuthGrantDocument = {
    id: randomUUID(),
    clientId: input.clientId,
    clientName: input.clientName,
    userUuid: input.userUuid,
    teamId: input.teamId,
    scope: input.scope,
    accessTokenHash: hashToken(accessToken),
    refreshTokenHash: hashToken(refreshToken),
    accessExpiresAt: new Date(now.getTime() + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000),
    refreshExpiresAt: new Date(now.getTime() + OAUTH_REFRESH_TOKEN_TTL_SECONDS * 1000),
    createdAt: now,
  };

  const col = await getCollection('oauthGrants');
  trackMongoOperation('insertOne', OAUTH_GRANTS_COLLECTION);
  await col.insertOne(normalizeDateValues(grant));
  return { grant, accessToken, refreshToken };
}

export async function getActiveOAuthGrantByAccessToken(
  rawToken: string,
): Promise<OAuthGrantDocument | null> {
  if (!rawToken) return null;
  const col = await getCollection('oauthGrants');
  trackMongoOperation('findOne', OAUTH_GRANTS_COLLECTION);
  return col.findOne({
    accessTokenHash: hashToken(rawToken),
    revokedAt: { $exists: false },
    accessExpiresAt: { $gt: new Date() },
  });
}

export async function rotateOAuthGrantRefreshToken(
  rawRefreshToken: string,
  clientId: string,
): Promise<
  | { ok: true; grant: OAuthGrantDocument; accessToken: string; refreshToken: string }
  | { ok: false; reason: 'invalid' | 'replayed' }
> {
  if (!rawRefreshToken) return { ok: false, reason: 'invalid' };
  const tokenHash = hashToken(rawRefreshToken);
  const col = await getCollection('oauthGrants');

  // Replay detection: if a previously rotated refresh token is presented, revoke the grant.
  trackMongoOperation('findOne', OAUTH_GRANTS_COLLECTION);
  const replayed = await col.findOne({
    previousRefreshTokenHash: tokenHash,
    clientId,
    revokedAt: { $exists: false },
  });
  if (replayed) {
    await revokeOAuthGrantById(replayed.id);
    return { ok: false, reason: 'replayed' };
  }

  const now = new Date();
  const nextAccessToken = `aymcp_${randomBytes(32).toString('base64url')}`;
  const nextRefreshToken = `aymcr_${randomBytes(32).toString('base64url')}`;
  const nextAccessExpiresAt = new Date(now.getTime() + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000);
  const nextRefreshExpiresAt = new Date(now.getTime() + OAUTH_REFRESH_TOKEN_TTL_SECONDS * 1000);

  trackMongoOperation('findOneAndUpdate', OAUTH_GRANTS_COLLECTION);
  const updated = await col.findOneAndUpdate(
    {
      refreshTokenHash: tokenHash,
      clientId,
      revokedAt: { $exists: false },
      refreshExpiresAt: { $gt: now },
    },
    {
      $set: {
        accessTokenHash: hashToken(nextAccessToken),
        refreshTokenHash: hashToken(nextRefreshToken),
        previousRefreshTokenHash: tokenHash,
        accessExpiresAt: nextAccessExpiresAt,
        refreshExpiresAt: nextRefreshExpiresAt,
        lastUsedAt: now,
      },
    },
    { returnDocument: 'after' },
  );

  if (!updated) return { ok: false, reason: 'invalid' };
  return { ok: true, grant: updated, accessToken: nextAccessToken, refreshToken: nextRefreshToken };
}

export async function touchOAuthGrantUsage(grantId: string): Promise<void> {
  const col = await getCollection('oauthGrants');
  trackMongoOperation('updateOne', OAUTH_GRANTS_COLLECTION);
  await col.updateOne({ id: grantId }, { $set: { lastUsedAt: new Date() } });
}

export async function revokeOAuthGrantById(grantId: string): Promise<boolean> {
  const col = await getCollection('oauthGrants');
  trackMongoOperation('updateOne', OAUTH_GRANTS_COLLECTION);
  const res = await col.updateOne(
    { id: grantId, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  );
  return res.modifiedCount > 0;
}

export async function revokeOAuthGrantByToken(rawToken: string): Promise<boolean> {
  if (!rawToken) return false;
  const tokenHash = hashToken(rawToken);
  const col = await getCollection('oauthGrants');
  trackMongoOperation('updateOne', OAUTH_GRANTS_COLLECTION);
  const res = await col.updateOne(
    {
      revokedAt: { $exists: false },
      $or: [{ accessTokenHash: tokenHash }, { refreshTokenHash: tokenHash }],
    },
    { $set: { revokedAt: new Date() } },
  );
  return res.modifiedCount > 0;
}

export async function revokeAllOAuthGrantsForTeam(teamId: string): Promise<number> {
  const col = await getCollection('oauthGrants');
  trackMongoOperation('updateMany', OAUTH_GRANTS_COLLECTION);
  const res = await col.updateMany(
    { teamId, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  );
  return res.modifiedCount;
}

export async function listActiveOAuthGrantsForTeam(
  teamId: string,
  userUuid?: string,
): Promise<OAuthGrantDocument[]> {
  const col = await getCollection('oauthGrants');
  trackMongoOperation('find', OAUTH_GRANTS_COLLECTION);
  const query: Record<string, unknown> = {
    teamId,
    revokedAt: { $exists: false },
    refreshExpiresAt: { $gt: new Date() },
  };
  if (userUuid) query.userUuid = userUuid;
  return col.find(query).sort({ createdAt: -1 }).toArray();
}

export function toOAuthGrantSummary(
  grant: OAuthGrantDocument,
  username: string,
): OAuthGrantSummary {
  return {
    id: grant.id,
    clientId: grant.clientId,
    clientName: grant.clientName,
    userUuid: grant.userUuid,
    username,
    teamId: grant.teamId,
    scopes: grant.scope.split(/\s+/).filter(Boolean),
    createdAt: grant.createdAt,
    lastUsedAt: grant.lastUsedAt,
    accessExpiresAt: grant.accessExpiresAt,
  };
}
