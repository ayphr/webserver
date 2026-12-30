import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT || 8080);
const UPSTREAM_URL = (process.env.UPSTREAM_URL || 'http://grafana-mcp:8000').replace(/\/+$/, '');
const UPSTREAM_HOST_HEADER = process.env.UPSTREAM_HOST_HEADER || 'grafana-mcp.ayphr.com';
const UPSTREAM_BEARER_TOKEN = (process.env.UPSTREAM_BEARER_TOKEN || '').trim();
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || 'https://grafana-mcp.ayphr.com').replace(/\/+$/, '');

const OAUTH_CLIENT_ID = (process.env.OAUTH_CLIENT_ID || '').trim();
const OAUTH_CLIENT_SECRET = (process.env.OAUTH_CLIENT_SECRET || '').trim();
const OAUTH_ADMIN_PASSWORD = (process.env.OAUTH_ADMIN_PASSWORD || '').trim();

const DEFAULT_REDIRECT_ALLOWLIST = 'https://vertexaisearch.cloud.google.com/oauth-redirect';
const REDIRECT_ALLOWLIST = new Set(
  (process.env.OAUTH_REDIRECT_ALLOWLIST || DEFAULT_REDIRECT_ALLOWLIST)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

const SIGNING_SECRET = (process.env.OAUTH_SIGNING_SECRET || '').trim()
  || createHash('sha256')
    .update(`ayphr-grafana-mcp-oauth:${OAUTH_CLIENT_SECRET}:${OAUTH_ADMIN_PASSWORD}`)
    .digest('hex');

const ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 3600; // 30 days
const AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface AuthCodeRecord {
  clientId: string;
  redirectUri: string;
  scope: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  expiresAt: number;
}

interface TokenPayload {
  typ: 'access' | 'refresh';
  sub: string;
  cid: string;
  scope: string;
  exp: number;
  jti: string;
}

const authCodes = new Map<string, AuthCodeRecord>();

function pruneAuthCodes(): void {
  const now = Date.now();
  for (const [code, rec] of authCodes.entries()) {
    if (rec.expiresAt <= now) authCodes.delete(code);
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signToken(payload: TokenPayload): string {
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = createHmac('sha256', SIGNING_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string, expectedType: 'access' | 'refresh'): TokenPayload | null {
  if (!token || !OAUTH_CLIENT_ID || !OAUTH_CLIENT_SECRET || !OAUTH_ADMIN_PASSWORD) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = createHmac('sha256', SIGNING_SECRET).update(body).digest('base64url');
  if (!safeEqual(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(body)) as TokenPayload;
    if (payload.typ !== expectedType) return null;
    if (payload.cid !== OAUTH_CLIENT_ID) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function issueTokenPair(scope: string): Response {
  const nowSec = Math.floor(Date.now() / 1000);
  const accessToken = signToken({
    typ: 'access',
    sub: 'admin',
    cid: OAUTH_CLIENT_ID,
    scope,
    exp: nowSec + ACCESS_TOKEN_TTL_SECONDS,
    jti: randomBytes(12).toString('base64url'),
  });
  const refreshToken = signToken({
    typ: 'refresh',
    sub: 'admin',
    cid: OAUTH_CLIENT_ID,
    scope,
    exp: nowSec + REFRESH_TOKEN_TTL_SECONDS,
    jti: randomBytes(12).toString('base64url'),
  });

  return Response.json(
    {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: refreshToken,
      scope,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        Pragma: 'no-cache',
      },
    },
  );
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

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderAuthorizePage(
  params: {
    clientId: string;
    redirectUri: string;
    state: string;
    scope: string;
    codeChallenge: string;
    codeChallengeMethod: string;
  },
  errorMessage?: string,
): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize Grafana MCP</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #0b0c10;
      color: #f4f4f5;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 380px;
      background: #14161c;
      border: 1px solid #262933;
      border-radius: 14px;
      padding: 28px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    h1 {
      margin: 0 0 8px;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    p {
      margin: 0 0 20px;
      font-size: 14px;
      line-height: 1.5;
      color: #a1a1aa;
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 500;
      margin-bottom: 8px;
      color: #d4d4d8;
    }
    input[type="password"] {
      width: 100%;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid #323644;
      background: #0b0c10;
      color: #f4f4f5;
      font-size: 14px;
      outline: none;
    }
    input[type="password"]:focus {
      border-color: #6366f1;
    }
    .error {
      margin: 12px 0 0;
      font-size: 13px;
      color: #f87171;
    }
    button {
      margin-top: 18px;
      width: 100%;
      padding: 10px 14px;
      border: 0;
      border-radius: 8px;
      background: #f4f4f5;
      color: #09090b;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { background: #e4e4e7; }
    .meta {
      margin-top: 16px;
      font-size: 12px;
      color: #71717a;
      word-break: break-all;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Authorize Grafana MCP</h1>
    <p>Enter your admin password to grant access to Ayphr's Grafana MCP server.</p>
    <form method="POST" action="/authorize">
      <input type="hidden" name="client_id" value="${escapeHtml(params.clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(params.redirectUri)}" />
      <input type="hidden" name="state" value="${escapeHtml(params.state)}" />
      <input type="hidden" name="scope" value="${escapeHtml(params.scope)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(params.codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(params.codeChallengeMethod)}" />
      <label for="password">Admin password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required autofocus />
      ${errorMessage ? `<div class="error" role="alert">${escapeHtml(errorMessage)}</div>` : ''}
      <button type="submit">Authorize</button>
    </form>
    <div class="meta">Redirecting to: ${escapeHtml(params.redirectUri)}</div>
  </main>
</body>
</html>`;

  return new Response(html, {
    status: errorMessage ? 401 : 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function isConfigured(): boolean {
  return Boolean(OAUTH_CLIENT_ID && OAUTH_CLIENT_SECRET && OAUTH_ADMIN_PASSWORD);
}

function extractClientCredentials(
  req: Request,
  bodyParams: URLSearchParams | Record<string, string>,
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

  if (bodyParams instanceof URLSearchParams) {
    return {
      clientId: bodyParams.get('client_id') || '',
      clientSecret: bodyParams.get('client_secret') || '',
    };
  }
  return {
    clientId: bodyParams.client_id || '',
    clientSecret: bodyParams.client_secret || '',
  };
}

function verifyPkce(verifier: string, challenge: string, method: string): boolean {
  if (!challenge) return true;
  if (!verifier) return false;
  if (method === 'S256') {
    const computed = createHash('sha256').update(verifier).digest('base64url');
    return safeEqual(computed, challenge);
  }
  if (!method || method === 'plain') {
    return safeEqual(verifier, challenge);
  }
  return false;
}

async function handleAuthorizeGet(url: URL): Promise<Response> {
  if (!isConfigured()) {
    return new Response(
      'OAuth proxy is not configured. Set GRAFANA_MCP_OAUTH_CLIENT_ID, GRAFANA_MCP_OAUTH_CLIENT_SECRET, and GRAFANA_MCP_OAUTH_ADMIN_PASSWORD in Dokploy.',
      { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    );
  }

  const responseType = url.searchParams.get('response_type') || '';
  const clientId = url.searchParams.get('client_id') || '';
  const redirectUri = url.searchParams.get('redirect_uri') || '';
  const state = url.searchParams.get('state') || '';
  const scope = url.searchParams.get('scope') || 'offline_access';
  const codeChallenge = url.searchParams.get('code_challenge') || '';
  const codeChallengeMethod = url.searchParams.get('code_challenge_method') || '';

  if (responseType !== 'code') {
    return new Response('Unsupported response_type (expected code)', { status: 400 });
  }
  if (!safeEqual(clientId, OAUTH_CLIENT_ID)) {
    return new Response('Invalid client_id', { status: 400 });
  }
  if (!REDIRECT_ALLOWLIST.has(redirectUri)) {
    return new Response('Invalid redirect_uri', { status: 400 });
  }

  return renderAuthorizePage({
    clientId,
    redirectUri,
    state,
    scope,
    codeChallenge,
    codeChallengeMethod,
  });
}

async function handleAuthorizePost(req: Request): Promise<Response> {
  if (!isConfigured()) {
    return new Response('OAuth proxy is not configured.', { status: 503 });
  }

  const raw = await req.text();
  const form = new URLSearchParams(raw);
  const clientId = form.get('client_id') || '';
  const redirectUri = form.get('redirect_uri') || '';
  const state = form.get('state') || '';
  const scope = form.get('scope') || 'offline_access';
  const codeChallenge = form.get('code_challenge') || '';
  const codeChallengeMethod = form.get('code_challenge_method') || '';
  const password = form.get('password') || '';

  if (!safeEqual(clientId, OAUTH_CLIENT_ID)) {
    return new Response('Invalid client_id', { status: 400 });
  }
  if (!REDIRECT_ALLOWLIST.has(redirectUri)) {
    return new Response('Invalid redirect_uri', { status: 400 });
  }

  if (!safeEqual(password, OAUTH_ADMIN_PASSWORD)) {
    return renderAuthorizePage(
      { clientId, redirectUri, state, scope, codeChallenge, codeChallengeMethod },
      'Incorrect password. Please try again.',
    );
  }

  pruneAuthCodes();
  const code = randomBytes(24).toString('base64url');
  authCodes.set(code, {
    clientId,
    redirectUri,
    scope,
    codeChallenge: codeChallenge || undefined,
    codeChallengeMethod: codeChallengeMethod || undefined,
    expiresAt: Date.now() + AUTH_CODE_TTL_MS,
  });

  const redirect = new URL(redirectUri);
  redirect.searchParams.set('code', code);
  if (state) redirect.searchParams.set('state', state);

  return Response.redirect(redirect.toString(), 302);
}

async function handleTokenPost(req: Request): Promise<Response> {
  if (!isConfigured()) {
    return oauthError('server_error', 'OAuth proxy is not configured', 503);
  }

  const contentType = req.headers.get('content-type') || '';
  let params: URLSearchParams | Record<string, string>;
  if (contentType.includes('application/json')) {
    try {
      params = (await req.json()) as Record<string, string>;
    } catch {
      return oauthError('invalid_request', 'Invalid JSON body', 400);
    }
  } else {
    params = new URLSearchParams(await req.text());
  }

  const get = (key: string): string =>
    params instanceof URLSearchParams ? params.get(key) || '' : params[key] || '';

  const { clientId, clientSecret } = extractClientCredentials(req, params);
  if (!safeEqual(clientId, OAUTH_CLIENT_ID) || !safeEqual(clientSecret, OAUTH_CLIENT_SECRET)) {
    return oauthError('invalid_client', 'Invalid client credentials', 401);
  }

  const grantType = get('grant_type');

  if (grantType === 'authorization_code') {
    pruneAuthCodes();
    const code = get('code');
    const redirectUri = get('redirect_uri');
    const codeVerifier = get('code_verifier');

    const record = authCodes.get(code);
    if (!record) {
      return oauthError('invalid_grant', 'Authorization code is invalid or expired', 400);
    }
    authCodes.delete(code);

    if (!safeEqual(record.clientId, clientId)) {
      return oauthError('invalid_grant', 'Authorization code was issued to another client', 400);
    }
    if (redirectUri && record.redirectUri !== redirectUri) {
      return oauthError('invalid_grant', 'redirect_uri mismatch', 400);
    }
    if (
      record.codeChallenge
      && !verifyPkce(codeVerifier, record.codeChallenge, record.codeChallengeMethod || 'plain')
    ) {
      return oauthError('invalid_grant', 'Invalid PKCE code_verifier', 400);
    }

    return issueTokenPair(record.scope || 'offline_access');
  }

  if (grantType === 'refresh_token') {
    const refreshToken = get('refresh_token');
    const payload = verifyToken(refreshToken, 'refresh');
    if (!payload) {
      return oauthError('invalid_grant', 'Refresh token is invalid or expired', 400);
    }
    return issueTokenPair(payload.scope || 'offline_access');
  }

  return oauthError('unsupported_grant_type', `Unsupported grant_type: ${grantType}`, 400);
}

function isAuthorizedRequest(req: Request): boolean {
  const auth = req.headers.get('authorization') || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return false;
  const token = auth.slice(7).trim();
  if (!token) return false;

  if (verifyToken(token, 'access')) return true;
  if (UPSTREAM_BEARER_TOKEN && safeEqual(token, UPSTREAM_BEARER_TOKEN)) return true;
  return false;
}

async function proxyToUpstream(req: Request, url: URL): Promise<Response> {
  const targetUrl = `${UPSTREAM_URL}${url.pathname}${url.search}`;
  const headers = new Headers(req.headers);
  headers.delete('host');
  headers.delete('authorization');
  headers.set('host', UPSTREAM_HOST_HEADER);
  if (UPSTREAM_BEARER_TOKEN) {
    headers.set('authorization', `Bearer ${UPSTREAM_BEARER_TOKEN}`);
  }

  const method = req.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';

  const upstreamResp = await fetch(targetUrl, {
    method,
    headers,
    body: hasBody ? req.body : undefined,
    redirect: 'manual',
  });

  const respHeaders = new Headers(upstreamResp.headers);
  respHeaders.delete('content-encoding');
  respHeaders.delete('content-length');

  return new Response(upstreamResp.body, {
    status: upstreamResp.status,
    statusText: upstreamResp.statusText,
    headers: respHeaders,
  });
}

Bun.serve({
  port: PORT,
  idleTimeout: 120,
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const { pathname } = url;

    if (pathname === '/healthz') {
      return new Response('ok', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }

    if (pathname === '/.well-known/oauth-authorization-server') {
      return Response.json({
        issuer: PUBLIC_BASE_URL,
        authorization_endpoint: `${PUBLIC_BASE_URL}/authorize`,
        token_endpoint: `${PUBLIC_BASE_URL}/token`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
        code_challenge_methods_supported: ['S256', 'plain'],
        scopes_supported: ['offline_access'],
      });
    }

    if (pathname === '/.well-known/oauth-protected-resource') {
      return Response.json({
        resource: `${PUBLIC_BASE_URL}/mcp`,
        authorization_servers: [PUBLIC_BASE_URL],
        bearer_methods_supported: ['header'],
        scopes_supported: ['offline_access'],
      });
    }

    if (pathname === '/authorize') {
      if (req.method === 'GET') return handleAuthorizeGet(url);
      if (req.method === 'POST') return handleAuthorizePost(req);
      return new Response('Method Not Allowed', { status: 405 });
    }

    if (pathname === '/token') {
      if (req.method === 'POST') return handleTokenPost(req);
      return new Response('Method Not Allowed', { status: 405 });
    }

    if (!isAuthorizedRequest(req)) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401,
        headers: {
          'Content-Type': 'application/json',
          'WWW-Authenticate': `Bearer realm="grafana-mcp", resource_metadata="${PUBLIC_BASE_URL}/.well-known/oauth-protected-resource"`,
        },
      });
    }

    return proxyToUpstream(req, url);
  },
});

console.log(
  `[grafana-mcp-auth] listening on :${PORT} -> ${UPSTREAM_URL} (public=${PUBLIC_BASE_URL}, configured=${isConfigured()})`,
);
