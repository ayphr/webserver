import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Punishment, Session, User, UserRole } from '@common';
import {
  createSession,
  deleteSession,
  deleteSessionsForUserUuid,
  deleteOtherSessionsForUserUuid,
  deleteSessionByTokenHash,
  getActiveSuspensionForUserUuid,
  getSessionByTokenHash,
  getUserFromUuid,
  updateSessionLastActive,
  updateUser,
  updateUserLastActive,
} from '../lib/db';
import { getPolicyStatus } from '../lib/policies';
import { isFeatureFlagEnabled, serviceSuspendedResponse } from '../lib/featureFlags';
import { hashToken } from '../lib/tokens';
import { getAuthEntry, setAuthEntry } from '../lib/authCache';
import {
  addSessionToBrowserJar,
  getSessionByTokenHash as getSessionRecordByTokenHash,
} from '../lib/db';
import {
  buildJarCookie,
  buildSessionCookie,
  getCookie,
  JAR_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  withSetCookies,
} from '../lib/cookies';
import { isSessionDeviceType, parseUserAgent, resolveLocationFromClient } from '../lib/session';
import { sessionsTotal } from '../lib/metrics';
import { publishDataUpdateToUser } from '../lib/dataRealtime';
import type { RouteParams } from './types';

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

export const TOKEN_EXPIRE_DURATION_SECONDS = 48 * 60 * 60; // 48 hours

const SESSION_ACTIVITY_THRESHOLD_MS = 60 * 1000;

// Per-request cache so handlers do not re-fetch the active suspension that
// requireAuth already loaded.
const requestSuspensionCache = new WeakMap<Request, Punishment | null>();

const PASSWORD_HASH_ALGORITHM = 'scrypt';
const PASSWORD_HASH_LENGTH = 64;

export type ClientSessionMeta = {
  timezone?: string;
  locale?: string;
  deviceType?: string;
};

export type AuthenticatedHandler = (request: Request, user: User, params: RouteParams) => Promise<Response> | Response;

export type AuthGuardOptions = {
  allowSuspended?: boolean;
  /** Allow access even when the user has not accepted the latest policies. */
  allowPolicyPending?: boolean;
  /** Allow access even when the user has not set up a verified email address. */
  allowEmailMissing?: boolean;
  /** Allow non-staff access while global service suspension is active. */
  allowDuringServiceSuspension?: boolean;
};

export function hasVerifiedEmail(user: User): boolean {
  return Boolean(user.email && user.emailVerifiedAt);
}

export type AuthErrorBody = {
  error: string;
};

export function getAuthError(message: string, status = 401): Response {
  return Response.json({ error: message } satisfies AuthErrorBody, { status });
}

export async function createPasswordHash(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, PASSWORD_HASH_LENGTH);
  return `${PASSWORD_HASH_ALGORITHM}$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, passwordHash?: string): Promise<boolean> {
  if (!passwordHash) return false;

  const [algorithm, salt, derivedHash] = passwordHash.split('$');
  if (algorithm !== PASSWORD_HASH_ALGORITHM || !salt || !derivedHash) return false;

  const stored = Buffer.from(derivedHash, 'hex');
  const computed = await scrypt(password, salt, PASSWORD_HASH_LENGTH);

  if (computed.length !== stored.length) return false;

  return timingSafeEqual(computed, stored);
}

export async function startSession(user: User, request: Request, meta: ClientSessionMeta = {}) {
  const token = randomBytes(32).toString('hex');
  const now = new Date();
  const userAgent = request.headers.get('user-agent') ?? undefined;
  const parsedUserAgent = parseUserAgent(userAgent);

  const session: Session = {
    id: crypto.randomUUID(),
    userUuid: user.uuid,
    tokenHash: hashToken(token),
    createdAt: now,
    lastActive: now,
    expiresAt: getExpiryDate(now),
    userAgent,
    browser: parsedUserAgent.browser,
    os: parsedUserAgent.os,
    deviceType: isSessionDeviceType(meta.deviceType) ? meta.deviceType : parsedUserAgent.deviceType,
    location: resolveLocationFromClient(meta),
  };

  await createSession(session);

  sessionsTotal.inc({ event: 'created' });

  user.lastActive = now;
  await updateUserLastActive(user.uuid, now);

  // Warm the auth cache so the client's first authenticated request does not
  // have to round-trip to MongoDB.
  await setAuthEntry(session.tokenHash, { session, user });

  return token;
}

export async function attachSessionCookies(
  user: User,
  request: Request,
  token: string,
  response: Response,
): Promise<Response> {
  const cookies = [buildSessionCookie(token)];
  const session = await getSessionRecordByTokenHash(hashToken(token)).catch(() => null);
  if (session) {
    const existingJarId = getCookie(request, JAR_COOKIE_NAME);
    const jarId = await addSessionToBrowserJar(existingJarId, {
      sessionId: session.id,
      userUuid: user.uuid,
    });
    cookies.push(buildJarCookie(jarId));
  }
  return withSetCookies(response, cookies);
}

export async function endCurrentSession(request: Request) {
  const token = getSessionToken(request);
  if (token) await deleteSessionByTokenHash(hashToken(token));
}

export async function endAllSessions(user: User) {
  await deleteSessionsForUserUuid(user.uuid);
  publishDataUpdateToUser(user.uuid, 'session_revoked');
}

export async function endOtherSessions(user: User, request: Request) {
  const token = getSessionToken(request);
  if (!token) return;
  await deleteOtherSessionsForUserUuid(user.uuid, hashToken(token));
  publishDataUpdateToUser(user.uuid, 'session_revoked');
}

export async function createUserRecord(user: User, password: string) {
  user.auth.passwordHash = await createPasswordHash(password);
  await updateUser(user);
  return user;
}

export function getExpiryDate(date: Date): Date {
  return new Date(date.getTime() + TOKEN_EXPIRE_DURATION_SECONDS * 1000);
}

export function getBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('Authorization');

  if (!authHeader?.startsWith('Bearer ')) return null;

  return authHeader.substring(7).trim();
}

export function getSessionToken(request: Request): string | null {
  const cookieToken = getCookie(request, SESSION_COOKIE_NAME);
  if (cookieToken) return cookieToken;
  return getBearerToken(request);
}

export async function getUserFromToken(token: string): Promise<User | null> {
  if (!token) return null;

  const tokenHash = hashToken(token);
  const cached = await getAuthEntry(tokenHash);

  let session: Session;
  let user: User;

  if (cached) {
    ({ session, user } = cached);

    if (Date.now() > session.expiresAt.getTime()) return null;
  } else {
    const storedSession = await getSessionByTokenHash(tokenHash);
    if (!storedSession) return null;

    if (Date.now() > storedSession.expiresAt.getTime()) {
      await deleteSession(storedSession.id);
      return null;
    }

    const storedUser = await getUserFromUuid(storedSession.userUuid);
    if (!storedUser) {
      await deleteSession(storedSession.id);
      return null;
    }

    session = storedSession;
    user = storedUser;
    await setAuthEntry(tokenHash, { session, user });
  }

  const now = new Date();
  let cacheDirty = false;

  if (now.getTime() - session.lastActive.getTime() > SESSION_ACTIVITY_THRESHOLD_MS) {
    session.lastActive = now;
    await updateSessionLastActive(session.id, now);
    cacheDirty = true;
  }

  if (now.getTime() - user.lastActive.getTime() > SESSION_ACTIVITY_THRESHOLD_MS) {
    user.lastActive = now;
    await updateUserLastActive(user.uuid, now);
    cacheDirty = true;
  }

  if (cacheDirty) await setAuthEntry(tokenHash, { session, user });

  return user;
}

export async function getUserFromRequest(request: Request): Promise<User | null> {
  const token = getSessionToken(request);
  if (!token) return null;
  return getUserFromToken(token);
}

const roleRank: Record<UserRole, number> = {
  user: 0,
  staff: 1
};

export function hasRoleAtLeast(userRole: UserRole, minimumRole: UserRole) {
  return (roleRank[userRole] || 0) >= (roleRank[minimumRole] || 0);
}

export function getCachedActiveSuspension(request: Request): Punishment | null | undefined {
  return requestSuspensionCache.get(request);
}

export function requireAuth(handler: AuthenticatedHandler, options: AuthGuardOptions = {}) {
  return async (request: Request, params: RouteParams) => {
    const user = await getUserFromRequest(request);

    if (!user) {
      return getAuthError('Unauthorized');
    }

    if (!options.allowDuringServiceSuspension && !hasRoleAtLeast(user.role, 'staff')) {
      if (await isFeatureFlagEnabled('service.suspended')) {
        return serviceSuspendedResponse();
      }
    }

    const activeSuspension = await getActiveSuspensionForUserUuid(user.uuid);
    requestSuspensionCache.set(request, activeSuspension);
    if (activeSuspension && !options.allowSuspended) {
      return Response.json(
        {
          error: 'Account suspended',
          suspension: activeSuspension,
        },
        { status: 403 },
      );
    }

    if (!options.allowPolicyPending) {
      const policyStatus = await getPolicyStatus(user);
      if (!policyStatus) {
        return Response.json(
          { error: 'Unable to verify policy status, please try again later' },
          { status: 503 },
        );
      }

      if (!policyStatus.upToDate) {
        return Response.json(
          {
            error: 'Policy acceptance required',
            policyStatus,
          },
          { status: 403 },
        );
      }
    }

    if (!options.allowEmailMissing && !hasVerifiedEmail(user)) {
      return Response.json(
        { error: 'Email setup required', emailSetupRequired: true },
        { status: 403 },
      );
    }

    return handler(request, user, params);
  };
}

export function requireRole(minimumRole: UserRole, handler: AuthenticatedHandler, options: AuthGuardOptions = {}) {
  return requireAuth(async (request, user, params) => {
    if (!hasRoleAtLeast(user.role, minimumRole)) {
      return getAuthError('Forbidden', 403);
    }

    return handler(request, user, params);
  }, options);
}
