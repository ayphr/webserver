import { getBearerToken, getAuthError, requireAuth } from '../auth';
import type { User } from '@common';
import { json, readValidatedJsonBody } from '../../lib/http';
import {
  activateChillOAuthGrant,
  approveChillOAuthRequest,
  createChillOAuthRequest,
  denyChillOAuthRequest,
  getActiveChillOAuthGrant,
  getApprovedChillOAuthCode,
  getPendingChillOAuthRequest,
  getChillSave,
  getUserFromUuid,
  getActiveSuspensionForUserUuid,
  writeChillSave,
} from '../../lib/db';
import {
  CHILL_OAUTH_CLIENT_ID,
  CHILL_AUTHORIZATION_CODE_TTL_MS,
  CHILL_AUTHORIZATION_REQUEST_TTL_MS,
  CHILL_ACCESS_TOKEN_TTL_SECONDS,
  generateChillOpaqueToken,
  hashChillOpaqueToken,
  parseChillAuthorizationParameters,
  validateChillSave,
  verifyChillPkce,
} from '../../lib/chillOAuth';
import { CLIENT_URL, CHILL_OAUTH_REDIRECT_URI } from '../../env';
import { createRateLimiter, tooManyRequests } from '../../lib/rateLimit';
import { getClientIp } from '../../lib/requestContext';
import type { ChillOAuthScope } from '../../lib/db/internal';

const authorizeLimiter = createRateLimiter(15 * 60 * 1000, 30, 'chill-oauth-authorize');
const consentLimiter = createRateLimiter(15 * 60 * 1000, 10, 'chill-oauth-consent');
const tokenLimiter = createRateLimiter(15 * 60 * 1000, 20, 'chill-oauth-token');

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function getSingleFormValue(form: URLSearchParams, name: string): string | null {
  const values = form.getAll(name);
  return values.length === 1 ? values[0]! : null;
}

function buildAuthorizationCallback(params: {
  redirectUri: string;
  state: string;
  code?: string;
  error?: string;
}): string {
  const callback = new URL(params.redirectUri);
  callback.searchParams.set('state', params.state);
  if (params.code) callback.searchParams.set('code', params.code);
  if (params.error) callback.searchParams.set('error', params.error);
  return callback.toString();
}

const handleAuthorizationRequestInfo = requireAuth(async (request, user) => {
  const requestId = new URL(request.url).searchParams.get('request_id');
  if (!requestId) return json({ error: 'invalid authorization request' }, 400);

  const userLimiter = await authorizeLimiter.check(`user:${user.uuid}`);
  if (!userLimiter.allowed) return tooManyRequests(userLimiter.retryAfterMs);

  const pending = await getPendingChillOAuthRequest(hashChillOpaqueToken(requestId), new Date());
  if (!pending) return json({ error: 'authorization request expired or already used' }, 410);

  return json({
    client: 'Chill',
    scopes: pending.scopes,
    account: { username: user.username },
  });
});

async function handleAuthorizationRequest(request: Request): Promise<Response> {
  if (!CHILL_OAUTH_REDIRECT_URI) {
    return json({ error: 'Chill authorization is not configured' }, 503);
  }

  const url = new URL(request.url);
  const requestId = url.searchParams.get('request_id');
  if (requestId !== null) {
    if (
      url.searchParams.getAll('request_id').length !== 1 ||
      [...url.searchParams.keys()].length !== 1 ||
      !/^[A-Za-z0-9_-]{43}$/.test(requestId)
    ) {
      return json({ error: 'invalid authorization request' }, 400);
    }
    return handleAuthorizationRequestInfo(request, {});
  }

  const ipCheck = await authorizeLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) return tooManyRequests(ipCheck.retryAfterMs);

  const authorization = parseChillAuthorizationParameters(url.searchParams, CHILL_OAUTH_REDIRECT_URI);
  if (!authorization) return json({ error: 'invalid OAuth authorization request' }, 400);

  const now = new Date();
  const requestToken = generateChillOpaqueToken();
  await createChillOAuthRequest({
    requestIdHash: hashChillOpaqueToken(requestToken),
    clientId: CHILL_OAUTH_CLIENT_ID,
    redirectUri: authorization.redirectUri,
    state: authorization.state,
    codeChallenge: authorization.codeChallenge,
    scopes: authorization.scopes,
    createdAt: now,
    expiresAt: new Date(now.getTime() + CHILL_AUTHORIZATION_REQUEST_TTL_MS),
  });

  const consentUrl = new URL('/oauth/chill', CLIENT_URL);
  consentUrl.searchParams.set('request_id', requestToken);
  return Response.redirect(consentUrl.toString(), 302);
}

const handleConsent = requireAuth(async (request, user): Promise<Response> => {
  const ipCheck = await consentLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) return tooManyRequests(ipCheck.retryAfterMs);

  const parsed = await readValidatedJsonBody(request, (value) => {
    if (!isRecord(value) || !exactKeys(value, ['request_id', 'approve'])) {
      throw new Error('request_id and approve are required');
    }
    if (typeof value.request_id !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value.request_id)) {
      throw new Error('invalid authorization request');
    }
    if (typeof value.approve !== 'boolean') throw new Error('approve must be a boolean');
    return { requestId: value.request_id, approve: value.approve };
  });
  if ('error' in parsed) return parsed.error;

  const userLimiter = await consentLimiter.check(`user:${user.uuid}`);
  if (!userLimiter.allowed) return tooManyRequests(userLimiter.retryAfterMs);

  const requestIdHash = hashChillOpaqueToken(parsed.value.requestId);
  const now = new Date();
  const pending = await getPendingChillOAuthRequest(requestIdHash, now);
  if (!pending) return json({ error: 'authorization request expired or already used' }, 410);

  if (!parsed.value.approve) {
    const denied = await denyChillOAuthRequest(requestIdHash, now);
    if (!denied) return json({ error: 'authorization request expired or already used' }, 410);
    return json({
      redirect_uri: buildAuthorizationCallback({
        redirectUri: pending.redirectUri,
        state: pending.state,
        error: 'access_denied',
      }),
    });
  }

  const code = generateChillOpaqueToken();
  const approved = await approveChillOAuthRequest(
    requestIdHash,
    user.uuid,
    hashChillOpaqueToken(code),
    now,
    new Date(now.getTime() + CHILL_AUTHORIZATION_CODE_TTL_MS),
  );
  if (!approved) return json({ error: 'authorization request expired or already used' }, 410);

  return json({
    redirect_uri: buildAuthorizationCallback({
      redirectUri: pending.redirectUri,
      state: pending.state,
      code,
    }),
  });
});

async function handleToken(request: Request): Promise<Response> {
  if (!CHILL_OAUTH_REDIRECT_URI) {
    return json({ error: 'Chill authorization is not configured' }, 503);
  }

  const ipCheck = await tokenLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) return tooManyRequests(ipCheck.retryAfterMs);

  const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (contentType !== 'application/x-www-form-urlencoded') {
    return json({ error: 'token request must be form encoded' }, 415);
  }

  const body = await request.text();
  if (Buffer.byteLength(body) > 8192) return json({ error: 'token request too large' }, 413);

  const form = new URLSearchParams(body);
  const allowedFields = new Set(['grant_type', 'code', 'redirect_uri', 'client_id', 'code_verifier']);
  if ([...form.keys()].some((field) => !allowedFields.has(field))) {
    return json({ error: 'invalid token request' }, 400);
  }

  const grantType = getSingleFormValue(form, 'grant_type');
  const code = getSingleFormValue(form, 'code');
  const redirectUri = getSingleFormValue(form, 'redirect_uri');
  const clientId = getSingleFormValue(form, 'client_id');
  const verifier = getSingleFormValue(form, 'code_verifier');
  if (grantType !== 'authorization_code' || !code || !redirectUri || !clientId || !verifier) {
    return json({ error: 'invalid token request' }, 400);
  }
  if (clientId !== CHILL_OAUTH_CLIENT_ID) return json({ error: 'invalid_client' }, 401);

  const now = new Date();
  const grant = await getApprovedChillOAuthCode(hashChillOpaqueToken(code), now);
  if (
    !grant ||
    grant.clientId !== clientId ||
    grant.redirectUri !== redirectUri ||
    redirectUri !== CHILL_OAUTH_REDIRECT_URI ||
    !verifyChillPkce(verifier, grant.codeChallenge)
  ) {
    return json({ error: 'invalid_grant' }, 400);
  }

  const accessToken = generateChillOpaqueToken();
  const expiresAt = new Date(now.getTime() + CHILL_ACCESS_TOKEN_TTL_SECONDS * 1000);
  const activated = await activateChillOAuthGrant(
    hashChillOpaqueToken(code),
    hashChillOpaqueToken(accessToken),
    now,
    expiresAt,
  );
  if (!activated) return json({ error: 'invalid_grant' }, 400);

  return json({
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: CHILL_ACCESS_TOKEN_TTL_SECONDS,
    scope: activated.scopes.join(' '),
  });
}

type ChillUserResult =
  | { ok: false; response: Response }
  | { ok: true; user: User };

async function getChillUser(request: Request, requiredScope: ChillOAuthScope): Promise<ChillUserResult> {
  const token = getBearerToken(request);
  if (!token) return { ok: false, response: getAuthError('Unauthorized') };

  const grant = await getActiveChillOAuthGrant(hashChillOpaqueToken(token), new Date());
  if (!grant || !grant.userUuid) return { ok: false, response: getAuthError('Unauthorized') };
  if (!grant.scopes.includes(requiredScope)) {
    return { ok: false, response: json({ error: 'Insufficient scope' }, 403) };
  }

  const user = await getUserFromUuid(grant.userUuid);
  if (!user) return { ok: false, response: getAuthError('Unauthorized') };
  if (await getActiveSuspensionForUserUuid(user.uuid)) {
    return { ok: false, response: json({ error: 'Account suspended' }, 403) };
  }
  return { ok: true, user };
}

function toSaveEnvelope(document: { save: unknown; revision: number; updatedAt: Date }) {
  return { save: document.save, revision: document.revision, updatedAt: document.updatedAt };
}

async function handleGetSave(request: Request): Promise<Response> {
  const result = await getChillUser(request, 'chill.save.read');
  if (!result.ok) return result.response;

  const document = await getChillSave(result.user.uuid);
  if (!document) return json({ error: 'save not found' }, 404);
  return json(toSaveEnvelope(document));
}

async function handlePutSave(request: Request): Promise<Response> {
  const result = await getChillUser(request, 'chill.save.write');
  if (!result.ok) return result.response;

  const parsed = await readValidatedJsonBody(request, (value) => {
    if (!isRecord(value) || !exactKeys(value, ['expectedRevision', 'save'])) {
      throw new Error('expectedRevision and save are required');
    }
    if (!Number.isSafeInteger(value.expectedRevision) || Number(value.expectedRevision) < 0) {
      throw new Error('expectedRevision must be a nonnegative safe integer');
    }
    const save = validateChillSave(value.save);
    if (!save) throw new Error('invalid Chill save payload');
    return { expectedRevision: value.expectedRevision as number, save };
  });
  if ('error' in parsed) return parsed.error;

  const write = await writeChillSave(
    result.user.uuid,
    parsed.value.expectedRevision,
    parsed.value.save,
    new Date(),
  );
  if (write.status === 'conflict') {
    return json(
      write.document
        ? toSaveEnvelope(write.document)
        : { save: null, revision: 0, updatedAt: null },
      409,
    );
  }
  return json(toSaveEnvelope(write.document));
}

export {
  handleAuthorizationRequest as handleChillAuthorization,
  handleConsent as handleChillConsent,
  handleToken as handleChillToken,
  handleGetSave as handleChillSaveGet,
  handlePutSave as handleChillSavePut,
};
