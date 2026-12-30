import { createHash, timingSafeEqual } from 'node:crypto';
import type {
  OAuthConsentApprovePayload,
  OAuthConsentApproveRequest,
  OAuthConsentDetailsPayload,
} from '@common';
import { CLIENT_URL } from '../../env';
import { requireAuth } from '../auth';
import { json } from '../../lib/http';
import { createRateLimiter } from '../../lib/rateLimit';
import { getClientIp } from '../../lib/requestContext';
import { getUserFromUuid } from '../../lib/db';
import { getTeamById, getTeamByMcpUrlKey } from '../../lib/db/teams';
import {
  OAUTH_ACCESS_TOKEN_TTL_SECONDS,
  consumeOAuthAuthCode,
  createOAuthAuthCode,
  createOAuthClient,
  createOAuthGrant,
  getOAuthClientById,
  revokeOAuthGrantByToken,
  rotateOAuthGrantRefreshToken,
} from '../../lib/db/oauth';
import { hashToken } from '../../lib/tokens';
import { getTeamMemberRole } from '../../lib/teamAccess';
import { requireMcpPlan, teamSupportsMcpServer } from '../../lib/planAccess';
import { logTeamAudit } from '../../lib/teamAuditService';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';

const registerLimiter = createRateLimiter(60 * 60_000, 30, 'oauth-register');
const tokenLimiter = createRateLimiter(60_000, 60, 'oauth-token');

const SUPPORTED_SCOPES = ['mcp:read', 'mcp:write', 'offline_access'] as const;
const SUPPORTED_SCOPE_SET = new Set<string>(SUPPORTED_SCOPES);

function getIssuerOrigin(): string {
  return CLIENT_URL.replace(/\/+$/, '');
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function oauthError(error: string, description: string, status = 400): Response {
  return Response.json(
    { error, error_description: description },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        Pragma: 'no-cache',
      },
    },
  );
}

function isAllowedRedirectUri(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:') return true;
    if (url.protocol === 'http:') {
      const host = url.hostname.toLowerCase();
      return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
    }
    return false;
  } catch {
    return false;
  }
}

function normalizeScopes(raw: string | undefined, allowWrites: boolean): string[] {
  const requested = (raw ?? 'mcp:read offline_access')
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => SUPPORTED_SCOPE_SET.has(s));

  const set = new Set<string>(requested);
  if (set.size === 0) set.add('mcp:read');
  if (!allowWrites) set.delete('mcp:write');
  // Write implies read.
  if (set.has('mcp:write')) set.add('mcp:read');
  return [...set];
}

function extractMcpUrlKeyFromResource(resource?: string | null): string | null {
  if (!resource) return null;
  try {
    const url = new URL(resource);
    const match = url.pathname.match(/^\/mcp\/([^/]+)\/?$/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    const match = resource.match(/^\/mcp\/([^/]+)\/?$/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  }
}

function verifyPkceS256(verifier: string, challenge: string): boolean {
  if (!verifier || !challenge) return false;
  const computed = createHash('sha256').update(verifier).digest('base64url');
  return safeEqual(computed, challenge);
}

function extractClientCredentials(
  req: Request,
  body: URLSearchParams | Record<string, unknown>,
): { clientId: string; clientSecret: string } {
  const auth = req.headers.get('authorization') || '';
  if (auth.toLowerCase().startsWith('basic ')) {
    try {
      const decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString('utf8');
      const idx = decoded.indexOf(':');
      if (idx !== -1) {
        return {
          clientId: decodeURIComponent(decoded.slice(0, idx)),
          clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
        };
      }
    } catch {
      return { clientId: '', clientSecret: '' };
    }
  }

  if (body instanceof URLSearchParams) {
    return {
      clientId: body.get('client_id') || '',
      clientSecret: body.get('client_secret') || '',
    };
  }
  return {
    clientId: typeof body.client_id === 'string' ? body.client_id : '',
    clientSecret: typeof body.client_secret === 'string' ? body.client_secret : '',
  };
}

async function parseOAuthBody(req: Request): Promise<URLSearchParams | Record<string, unknown> | null> {
  const contentType = req.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      return (await req.json()) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  try {
    return new URLSearchParams(await req.text());
  } catch {
    return null;
  }
}

function getBodyParam(body: URLSearchParams | Record<string, unknown>, key: string): string {
  if (body instanceof URLSearchParams) return body.get(key) || '';
  const value = body[key];
  return typeof value === 'string' ? value : '';
}

function isUserMemberOfTeam(user: { uuid: string; teamId?: string; teamIds?: string[] }, teamId: string): boolean {
  if (user.teamId === teamId) return true;
  return Boolean(user.teamIds?.includes(teamId));
}

export async function handleOAuthAuthorizationServerMetadata(): Promise<Response> {
  const issuer = getIssuerOrigin();
  return Response.json({
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...SUPPORTED_SCOPES],
  });
}

export async function handleOAuthProtectedResourceMetadata(
  _req: Request,
  params: Record<string, string>,
): Promise<Response> {
  const issuer = getIssuerOrigin();
  const urlKey = params.urlKey ? decodeURIComponent(params.urlKey) : null;
  const resource = urlKey ? `${issuer}/mcp/${encodeURIComponent(urlKey)}` : `${issuer}/mcp`;
  return Response.json({
    resource,
    authorization_servers: [issuer],
    bearer_methods_supported: ['header'],
    scopes_supported: [...SUPPORTED_SCOPES],
  });
}

/** RFC 7591 Dynamic Client Registration */
export async function handleOAuthRegister(req: Request): Promise<Response> {
  if (!(await isFeatureFlagEnabled('auth.oauthEnabled'))) {
    return oauthError('temporarily_unavailable', 'OAuth 2.0 flows are currently disabled.', 503);
  }
  const ip = getClientIp(req) || 'unknown';
  const limit = await registerLimiter.check(ip);
  if (!limit.allowed) {
    return oauthError('invalid_client_metadata', 'Too many client registrations. Try again later.', 429);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return oauthError('invalid_client_metadata', 'Invalid JSON body', 400);
  }

  const redirectUrisRaw = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  const redirectUris = redirectUrisRaw
    .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    .map((u) => u.trim());

  if (redirectUris.length === 0 || redirectUris.length > 10) {
    return oauthError('invalid_redirect_uri', 'Provide 1 to 10 valid redirect_uris', 400);
  }
  if (!redirectUris.every(isAllowedRedirectUri)) {
    return oauthError(
      'invalid_redirect_uri',
      'redirect_uris must use https:// or http:// loopback (localhost / 127.0.0.1 / [::1])',
      400,
    );
  }

  const clientName = typeof body.client_name === 'string' && body.client_name.trim()
    ? body.client_name.trim().slice(0, 100)
    : 'MCP Client';

  const authMethodRaw = typeof body.token_endpoint_auth_method === 'string'
    ? body.token_endpoint_auth_method
    : 'none';
  const tokenEndpointAuthMethod: 'none' | 'client_secret_basic' | 'client_secret_post' =
    authMethodRaw === 'client_secret_basic' || authMethodRaw === 'client_secret_post'
      ? authMethodRaw
      : 'none';

  const grantTypes = ['authorization_code', 'refresh_token'];
  const responseTypes = ['code'];

  const { client, clientSecret } = await createOAuthClient({
    clientName,
    redirectUris,
    grantTypes,
    responseTypes,
    tokenEndpointAuthMethod,
  });

  return Response.json(
    {
      client_id: client.clientId,
      ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      grant_types: client.grantTypes,
      response_types: client.responseTypes,
      token_endpoint_auth_method: client.tokenEndpointAuthMethod,
    },
    { status: 201, headers: { 'Cache-Control': 'no-store' } },
  );
}

/** Validates OAuth authorize parameters and redirects to the React SPA consent screen. */
export async function handleOAuthAuthorize(req: Request): Promise<Response> {
  if (!(await isFeatureFlagEnabled('auth.oauthEnabled'))) {
    return oauthError('temporarily_unavailable', 'OAuth 2.0 flows are currently disabled.', 503);
  }
  const url = new URL(req.url);
  const responseType = url.searchParams.get('response_type') || '';
  const clientId = url.searchParams.get('client_id') || '';
  const redirectUri = url.searchParams.get('redirect_uri') || '';
  const state = url.searchParams.get('state') || '';
  const scope = url.searchParams.get('scope') || 'mcp:read offline_access';
  const codeChallenge = url.searchParams.get('code_challenge') || '';
  const codeChallengeMethod = url.searchParams.get('code_challenge_method') || '';
  const resource = url.searchParams.get('resource') || '';

  if (responseType !== 'code') {
    return oauthError('unsupported_response_type', 'Only response_type=code is supported', 400);
  }
  const client = await getOAuthClientById(clientId);
  if (!client) {
    return oauthError('invalid_client', 'Unknown client_id', 400);
  }
  if (!client.redirectUris.includes(redirectUri)) {
    return oauthError('invalid_request', 'redirect_uri is not registered for this client', 400);
  }
  if (!codeChallenge || codeChallengeMethod !== 'S256') {
    return oauthError('invalid_request', 'PKCE S256 code_challenge is required', 400);
  }
  if (resource) {
    const urlKey = extractMcpUrlKeyFromResource(resource);
    if (!urlKey) {
      return oauthError('invalid_request', 'Invalid resource URL', 400);
    }
    const team = await getTeamByMcpUrlKey(urlKey);
    if (!team || !teamSupportsMcpServer(team) || !team.mcp?.enabled) {
      return oauthError('invalid_request', 'MCP server is not available for the requested resource', 400);
    }
  }

  const consentUrl = new URL('/oauth/consent', getIssuerOrigin());
  consentUrl.searchParams.set('client_id', clientId);
  consentUrl.searchParams.set('redirect_uri', redirectUri);
  if (state) consentUrl.searchParams.set('state', state);
  consentUrl.searchParams.set('scope', scope);
  consentUrl.searchParams.set('code_challenge', codeChallenge);
  consentUrl.searchParams.set('code_challenge_method', codeChallengeMethod);
  if (resource) consentUrl.searchParams.set('resource', resource);

  return Response.redirect(consentUrl.toString(), 302);
}

/** Authenticated endpoint backing the /oauth/consent React page. */
export const handleOAuthConsentDetails = requireAuth(async (req, user) => {
  if (!(await isFeatureFlagEnabled('auth.oauthEnabled'))) {
    return featureFlagDisabledResponse('auth.oauthEnabled');
  }
  const url = new URL(req.url);
  const clientId = url.searchParams.get('client_id') || '';
  const redirectUri = url.searchParams.get('redirect_uri') || '';
  const rawScope = url.searchParams.get('scope') || 'mcp:read offline_access';
  const resource = url.searchParams.get('resource') || '';

  const client = await getOAuthClientById(clientId);
  if (!client || !client.redirectUris.includes(redirectUri)) {
    return json({ error: 'Invalid OAuth client or redirect URI' }, 400);
  }

  const urlKey = extractMcpUrlKeyFromResource(resource);
  const team = urlKey
    ? await getTeamByMcpUrlKey(urlKey)
    : user.teamId
      ? await getTeamById(user.teamId)
      : null;

  if (!team || !isUserMemberOfTeam(user, team.id)) {
    return json({ error: 'You do not belong to the requested team' }, 403);
  }
  const planErr = requireMcpPlan(team);
  if (planErr) return planErr;
  if (!team.mcp?.enabled || !team.mcp.urlKey) {
    return json({ error: 'MCP server is not enabled for this team' }, 403);
  }

  const payload: OAuthConsentDetailsPayload = {
    clientId: client.clientId,
    clientName: client.clientName,
    teamId: team.id,
    teamName: team.name ?? 'Team',
    urlKey: team.mcp.urlKey,
    redirectUri,
    requestedScopes: normalizeScopes(rawScope, team.mcp.allowWrites),
    allowWrites: team.mcp.allowWrites,
    currentRole: getTeamMemberRole(user, team),
  };

  return json(payload);
});

/** Authenticated endpoint approving consent and issuing a single-use auth code. */
export const handleOAuthConsentApprove = requireAuth(async (req, user) => {
  if (!(await isFeatureFlagEnabled('auth.oauthEnabled'))) {
    return featureFlagDisabledResponse('auth.oauthEnabled');
  }
  let body: OAuthConsentApproveRequest;
  try {
    body = (await req.json()) as OAuthConsentApproveRequest;
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const client = await getOAuthClientById(body.clientId);
  if (!client || !client.redirectUris.includes(body.redirectUri)) {
    return json({ error: 'Invalid OAuth client or redirect URI' }, 400);
  }
  if (!body.codeChallenge || body.codeChallengeMethod !== 'S256') {
    return json({ error: 'PKCE S256 code_challenge is required' }, 400);
  }

  const team = await getTeamById(body.teamId);
  if (!team || !isUserMemberOfTeam(user, team.id)) {
    return json({ error: 'You do not belong to this team' }, 403);
  }
  if (!teamSupportsMcpServer(team) || !team.mcp?.enabled) {
    return json({ error: 'MCP server is not enabled for this team' }, 403);
  }
  if (body.resource) {
    const resourceUrlKey = extractMcpUrlKeyFromResource(body.resource);
    if (!resourceUrlKey || resourceUrlKey !== team.mcp.urlKey) {
      return json({ error: 'Resource does not match the selected team MCP endpoint' }, 400);
    }
  }

  const grantedScopes = normalizeScopes(body.scope, team.mcp.allowWrites);
  const code = await createOAuthAuthCode({
    clientId: client.clientId,
    userUuid: user.uuid,
    teamId: team.id,
    redirectUri: body.redirectUri,
    scope: grantedScopes.join(' '),
    codeChallenge: body.codeChallenge,
    codeChallengeMethod: 'S256',
    resource: body.resource,
  });

  const redirect = new URL(body.redirectUri);
  redirect.searchParams.set('code', code);
  if (body.state) redirect.searchParams.set('state', body.state);

  const payload: OAuthConsentApprovePayload = { redirectTo: redirect.toString() };
  return json(payload);
});

export async function handleOAuthToken(req: Request): Promise<Response> {
  if (!(await isFeatureFlagEnabled('auth.oauthEnabled'))) {
    return oauthError('temporarily_unavailable', 'OAuth 2.0 flows are currently disabled.', 503);
  }
  const ip = getClientIp(req) || 'unknown';
  const limit = await tokenLimiter.check(ip);
  if (!limit.allowed) {
    return oauthError('invalid_request', 'Too many token requests. Try again later.', 429);
  }

  const body = await parseOAuthBody(req);
  if (!body) return oauthError('invalid_request', 'Invalid request body', 400);

  const { clientId, clientSecret } = extractClientCredentials(req, body);
  const client = await getOAuthClientById(clientId);
  if (!client) return oauthError('invalid_client', 'Unknown client', 401);

  if (client.tokenEndpointAuthMethod !== 'none') {
    if (!clientSecret || !client.clientSecretHash || !safeEqual(hashToken(clientSecret), client.clientSecretHash)) {
      return oauthError('invalid_client', 'Invalid client credentials', 401);
    }
  }

  const grantType = getBodyParam(body, 'grant_type');

  if (grantType === 'authorization_code') {
    const code = getBodyParam(body, 'code');
    const redirectUri = getBodyParam(body, 'redirect_uri');
    const codeVerifier = getBodyParam(body, 'code_verifier');

    const record = await consumeOAuthAuthCode(code);
    if (!record) return oauthError('invalid_grant', 'Authorization code is invalid or expired', 400);
    if (!safeEqual(record.clientId, client.clientId)) {
      return oauthError('invalid_grant', 'Authorization code was issued to another client', 400);
    }
    if (!redirectUri || record.redirectUri !== redirectUri) {
      return oauthError('invalid_grant', 'redirect_uri mismatch', 400);
    }
    if (!verifyPkceS256(codeVerifier, record.codeChallenge)) {
      return oauthError('invalid_grant', 'Invalid PKCE code_verifier', 400);
    }

    const team = await getTeamById(record.teamId);
    if (!team || !teamSupportsMcpServer(team) || !team.mcp?.enabled) {
      return oauthError('invalid_grant', 'MCP server is disabled for this team', 400);
    }

    const { grant, accessToken, refreshToken } = await createOAuthGrant({
      clientId: client.clientId,
      clientName: client.clientName,
      userUuid: record.userUuid,
      teamId: record.teamId,
      scope: record.scope,
    });

    const grantUser = await getUserFromUuid(record.userUuid);
    await logTeamAudit({
      teamId: record.teamId,
      actorUuid: record.userUuid,
      actorUsername: grantUser?.username ?? grant.userUuid,
      action: 'mcp.grant_created',
      details: { grantId: grant.id, clientId: client.clientId, clientName: client.clientName, scope: grant.scope },
    }).catch(() => undefined);

    return Response.json(
      {
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: refreshToken,
        scope: grant.scope,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } },
    );
  }

  if (grantType === 'refresh_token') {
    const rawRefresh = getBodyParam(body, 'refresh_token');
    const rotated = await rotateOAuthGrantRefreshToken(rawRefresh, client.clientId);
    if (!rotated.ok) {
      return oauthError(
        'invalid_grant',
        rotated.reason === 'replayed'
          ? 'Refresh token reuse detected; grant revoked'
          : 'Refresh token is invalid or expired',
        400,
      );
    }

    return Response.json(
      {
        access_token: rotated.accessToken,
        token_type: 'Bearer',
        expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: rotated.refreshToken,
        scope: rotated.grant.scope,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } },
    );
  }

  return oauthError('unsupported_grant_type', `Unsupported grant_type: ${grantType}`, 400);
}

export async function handleOAuthRevoke(req: Request): Promise<Response> {
  const body = await parseOAuthBody(req);
  if (!body) return new Response(null, { status: 200 });
  const token = getBodyParam(body, 'token');
  if (token) await revokeOAuthGrantByToken(token);
  return new Response(null, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
