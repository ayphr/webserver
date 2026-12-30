import { randomBytes } from 'node:crypto';
import { isDuplicateKeyError, json, readJsonBody, readValidatedJsonBody } from '../../lib/http';
import {
  attachSessionCookies,
  createPasswordHash,
  endAllSessions,
  endCurrentSession,
  endOtherSessions,
  getCachedActiveSuspension,
  getExpiryDate,
  getUserFromRequest,
  requireAuth,
  startSession,
  verifyPassword,
} from '../auth';
import {
  clearBrowserJar,
  countPasskeysForUser,
  getActiveSuspensionForUserUuid,
  getBrowserJar,
  getSessionById,
  getUserFromUsername,
  getUserFromUuid,
  rotateSessionToken,
  removeUserFromBrowserJar,
  updateUser,
  getUserByEmail,
} from '../../lib/db';
import {
  buildJarCookie,
  buildSessionCookie,
  buildTrustedDeviceCookie,
  getCookie,
  JAR_COOKIE_NAME,
  TRUSTED_DEVICE_COOKIE_NAME,
  withSetCookies,
} from '../../lib/cookies';
import { type User, normalizeCountryCode } from '@common';
import { toPublicUser, toSelfUser } from '../../lib/user';
import { DEFAULT_BIO } from '@common/utils/bio';
import { getPasswordValidationErrors } from '@common/utils/password';
import { getUsernameValidationError } from '@common/utils/username';
import { normalizeEmail, getEmailValidationError } from '@common/utils/email';
import { verifyEmailCode, sendEmailCode, type SendEmailCodeResult } from '../../lib/email';
import { notifyLogin } from '../../lib/notifications';
import { hashToken } from '../../lib/tokens';
import { getClientIp } from '../../lib/requestContext';
import { createRateLimiter, tooManyRequests } from '../../lib/rateLimit';
import { authEventsTotal, userRegistrationsByCountry , setTotalUsers } from '../../lib/metrics';
import { getUserCount } from '../../lib/db/users';
import { getPolicyStatus, getPolicyVersions } from '../../lib/policies';
import { validateAuthPayload, type AuthPayload } from '../../lib/authValidation';
import { provisionRegisteredUser } from '../../lib/authRegistrationService';
import { findUserByLoginIdentifier, shouldVerifyNewDevice } from '../../lib/authIdentityService';
import { deleteUserAccount } from '../../lib/authAccountService';
import { changeUserPassword } from '../../lib/authPasswordService';
import {
  featureFlagDisabledResponse,
  isFeatureFlagEnabled,
  serviceSuspendedResponse,
} from '../../lib/featureFlags';

const POLICY_FETCH_ERROR = 'Unable to load the latest policies, please try again later';

const registerLimiter = createRateLimiter(60 * 60 * 1000, 10, 'register');

export function deviceFingerprint(request: Request): string | null {
  const userAgent = request.headers.get('user-agent');
  if (!userAgent) return null;
  return hashToken(userAgent);
}

export function resolveTrustedDeviceToken(request: Request): { token: string; fingerprint: string; isNewCookie: boolean } {
  const existing = getCookie(request, TRUSTED_DEVICE_COOKIE_NAME);
  if (existing) {
    return { token: existing, fingerprint: hashToken(`device:${existing}`), isNewCookie: false };
  }
  const token = randomBytes(32).toString('hex');
  return { token, fingerprint: hashToken(`device:${token}`), isNewCookie: true };
}

const loginLimiter = createRateLimiter(15 * 60 * 1000, 20, 'login');
const passwordVerifyLimiter = createRateLimiter(15 * 60 * 1000, 10, 'password-verify');

type FailedDeviceVerification = Exclude<SendEmailCodeResult, { status: 'sent' }>;

/**
 * New-device logins must fail closed. If we cannot deliver a verification code
 * we never trust the device or start a session; the client must retry or use
 * the normal email/password recovery path.
 */
export function deviceVerificationFailure(result: FailedDeviceVerification): Response {
  if (result.status === 'rate_limited') return tooManyRequests(result.retryAfterMs);

  return json({
    error: result.status === 'not_configured'
      ? 'Device verification is unavailable because email delivery is not configured; please try again later or use account recovery.'
      : 'Device verification is unavailable right now; please try again later or use account recovery.',
    verificationUnavailable: true,
  }, result.status === 'not_configured' ? 503 : 502);
}

async function handleRegister(request: Request) {
  if (!(await isFeatureFlagEnabled('auth.signUpsEnabled'))) {
    authEventsTotal.inc({ event: 'register', result: 'disabled' });
    return featureFlagDisabledResponse('auth.signUpsEnabled');
  }

  const ipCheck = await registerLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) {
    authEventsTotal.inc({ event: 'register', result: 'rate_limited' });
    return tooManyRequests(ipCheck.retryAfterMs);
  }

  const parsed = await readValidatedJsonBody(request, validateAuthPayload);
  if ('error' in parsed) return parsed.error;
  const body = parsed.value;

  if (!body?.username || !body.password) {
    authEventsTotal.inc({ event: 'register', result: 'invalid' });
    return json({ error: 'username and password are required' }, 400);
  }

  const username = body.username.trim();
  const password = body.password;

  const usernameError = getUsernameValidationError(username);
  if (usernameError) {
    authEventsTotal.inc({ event: 'register', result: 'invalid' });
    return json({ error: usernameError }, 400);
  }

  if (body.acceptPolicies !== true) {
    authEventsTotal.inc({ event: 'register', result: 'invalid' });
    return json({ error: 'You must agree to the Terms of Service and Privacy Policy' }, 400);
  }

  const passwordValidationErrors = getPasswordValidationErrors(password);
  if (passwordValidationErrors.length > 0) {
    authEventsTotal.inc({ event: 'register', result: 'invalid' });
    return json({ error: passwordValidationErrors[0] }, 400);
  }

  const email = body.email ? normalizeEmail(body.email) : '';
  const emailError = getEmailValidationError(email);
  if (emailError) {
    authEventsTotal.inc({ event: 'register', result: 'invalid' });
    return json({ error: emailError }, 400);
  }
  if (!body.code) {
    authEventsTotal.inc({ event: 'register', result: 'invalid' });
    return json({ error: 'email verification code is required' }, 400);
  }

  const verifyResult = await verifyEmailCode({ email, purpose: 'register', code: body.code });
  if (verifyResult.status !== 'verified') {
    authEventsTotal.inc({ event: 'register', result: 'invalid_code' });
    return json({ error: 'invalid or expired email verification code' }, 400);
  }

  const existingEmail = await getUserByEmail(email);
  if (existingEmail) {
    authEventsTotal.inc({ event: 'register', result: 'conflict' });
    return json({ error: 'email is already registered' }, 409);
  }

  const policyVersions = await getPolicyVersions();
  if (!policyVersions) {
    authEventsTotal.inc({ event: 'register', result: 'error' });
    return json({ error: POLICY_FETCH_ERROR }, 503);
  }

  let country: string | undefined;
  if (typeof body.country === 'string') {
    const countryCode = normalizeCountryCode(body.country);
    if (!countryCode) {
      authEventsTotal.inc({ event: 'register', result: 'invalid' });
      return json({ error: 'country must be a valid ISO 3166-1 alpha-2 code' }, 400);
    }
    country = countryCode;
  }

  const now = new Date();
  const trustedDevice = resolveTrustedDeviceToken(request);
  const fingerprint = trustedDevice.fingerprint;
  const user: User = {
    uuid: crypto.randomUUID(),
    username,
    email,
    emailVerifiedAt: now,
    trustedDevices: fingerprint ? [fingerprint] : undefined,
    role: 'user',
    bio: DEFAULT_BIO,
    socialLinks: {},
    policyAgreements: {
      tos: policyVersions.tos,
      privacy: policyVersions.privacy,
    },
    auth: {
      passwordHash: await createPasswordHash(password),
    },
    createdAt: now,
    lastActive: now,
    country,
  };

  try {
    const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';
    await provisionRegisteredUser(user, inviteToken);
  } catch (error) {
    // The unique username/email indexes are the source of truth, closing the
    // check-then-insert race.
    if (isDuplicateKeyError(error)) {
      const [existingUsername, existingEmail] = await Promise.all([
        getUserFromUsername(username),
        getUserByEmail(email),
      ]);
      if (existingUsername) {
        authEventsTotal.inc({ event: 'register', result: 'conflict' });
        return json({ error: 'username already exists' }, 409);
      }
      if (existingEmail) {
        authEventsTotal.inc({ event: 'register', result: 'conflict' });
        return json({ error: 'email is already registered' }, 409);
      }
      authEventsTotal.inc({ event: 'register', result: 'conflict' });
      return json({ error: 'username already exists' }, 409);
    }
    throw error;
  }

  authEventsTotal.inc({ event: 'register', result: 'success' });
  userRegistrationsByCountry.inc({ country: country ?? 'unknown' });
  try {
    setTotalUsers(await getUserCount());
  } catch {
    // best effort
  }

  const token = await startSession(user, request, { timezone: body.timezone, locale: body.locale, deviceType: body.deviceType });

  const policyStatus = await getPolicyStatus(user);

  const regResponse = await attachSessionCookies(
    user,
    request,
    token,
    json({ user: await toSelfUser(user), policyStatus, expiresAt: getExpiryDate(now) }, 201),
  );
  return trustedDevice.isNewCookie ? withSetCookies(regResponse, [buildTrustedDeviceCookie(trustedDevice.token)]) : regResponse;
}

async function handleLogin(request: Request) {
  const ipCheck = await loginLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) {
    authEventsTotal.inc({ event: 'login', result: 'rate_limited' });
    return tooManyRequests(ipCheck.retryAfterMs);
  }

  const parsed = await readValidatedJsonBody(request, validateAuthPayload);
  if ('error' in parsed) return parsed.error;
  const body = parsed.value;

  if (!body?.username || !body.password) {
    authEventsTotal.inc({ event: 'login', result: 'invalid' });
    return json({ error: 'username and password are required' }, 400);
  }

  const username = body.username.trim();
  const password = body.password;

  const loginIdentifier = username;
  const rateLimitKey = loginIdentifier.includes('@')
    ? normalizeEmail(loginIdentifier)
    : loginIdentifier.toLowerCase();
  const userCheck = await loginLimiter.check(`user:${rateLimitKey}`);
  if (!userCheck.allowed) {
    authEventsTotal.inc({ event: 'login', result: 'rate_limited' });
    return tooManyRequests(userCheck.retryAfterMs);
  }

  const user = await findUserByLoginIdentifier(loginIdentifier);
  if (!user || !(await verifyPassword(password, user.auth.passwordHash))) {
    authEventsTotal.inc({ event: 'login', result: 'invalid_credentials' });
    return json({ error: 'invalid username or password' }, 401);
  }

  if (user.role !== 'staff' && (await isFeatureFlagEnabled('service.suspended'))) {
    authEventsTotal.inc({ event: 'login', result: 'service_suspended' });
    return serviceSuspendedResponse();
  }

  const activeSuspension = await getActiveSuspensionForUserUuid(user.uuid);

  const trustedDevice = resolveTrustedDeviceToken(request);
  const fingerprint = trustedDevice.fingerprint;
  const trusted = user.trustedDevices ?? [];
  const fingerprintTrusted = !trustedDevice.isNewCookie && trusted.includes(fingerprint);
  const isNewDevice = shouldVerifyNewDevice(user, fingerprint);

  if (isNewDevice) {
    const result = await sendEmailCode({ email: user.email!, purpose: 'login', userUuid: user.uuid });
    if (result.status === 'sent') {
      authEventsTotal.inc({ event: 'login', result: 'device_verification' });
      return json({ requiresDeviceVerification: true, expiresAt: result.expiresAt }, 200);
    }

    // Fail closed: no session and no trusted-device mutation when the code
    // could not be delivered.
    authEventsTotal.inc({
      event: 'login',
      result: result.status === 'rate_limited' ? 'rate_limited' : 'verification_unavailable',
    });
    return deviceVerificationFailure(result);
  }

  // Trust this device (first login or already trusted).
  if (fingerprint && !trusted.includes(fingerprint)) {
    user.trustedDevices = [...trusted, fingerprint];
    await updateUser(user);
  }

  const now = new Date();
  const token = await startSession(user, request, { timezone: body.timezone, locale: body.locale, deviceType: body.deviceType });

  authEventsTotal.inc({ event: 'login', result: 'success' });

  await notifyLogin(user, request, { timezone: body.timezone, locale: body.locale, deviceType: body.deviceType }, { sendEmail: !fingerprintTrusted });

  const policyStatus = await getPolicyStatus(user);

  const loginResponse = await attachSessionCookies(
    user,
    request,
    token,
    json({
      user: await toSelfUser(user),
      suspension: activeSuspension,
      policyStatus,
      expiresAt: getExpiryDate(now),
      hasPasskeys: (await countPasskeysForUser(user.uuid)) > 0,
    }),
  );
  return trustedDevice.isNewCookie ? withSetCookies(loginResponse, [buildTrustedDeviceCookie(trustedDevice.token)]) : loginResponse;
}

const loginVerifyLimiter = createRateLimiter(15 * 60 * 1000, 10, 'login-verify');

async function handleVerifyLogin(request: Request) {
  const ipCheck = await loginVerifyLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) {
    authEventsTotal.inc({ event: 'login_verify', result: 'rate_limited' });
    return tooManyRequests(ipCheck.retryAfterMs);
  }

  const parsed = await readValidatedJsonBody(request, validateAuthPayload);
  if ('error' in parsed) return parsed.error;
  const body = parsed.value;

  if (!body?.username || !body.code) {
    authEventsTotal.inc({ event: 'login_verify', result: 'invalid' });
    return json({ error: 'username and verification code are required' }, 400);
  }

  const username = body.username.trim();
  const code = body.code.trim();

  const verifyRateLimitKey = username.includes('@')
    ? normalizeEmail(username)
    : username.toLowerCase();
  const userCheck = await loginVerifyLimiter.check(`user:${verifyRateLimitKey}`);
  if (!userCheck.allowed) {
    authEventsTotal.inc({ event: 'login_verify', result: 'rate_limited' });
    return tooManyRequests(userCheck.retryAfterMs);
  }

  const user = await findUserByLoginIdentifier(username);
  if (!user?.email || !user.emailVerifiedAt) {
    authEventsTotal.inc({ event: 'login_verify', result: 'invalid' });
    return json({ error: 'invalid or expired code' }, 400);
  }

  const verifyResult = await verifyEmailCode({ email: user.email, purpose: 'login', code, userUuid: user.uuid });
  if (verifyResult.status !== 'verified') {
    authEventsTotal.inc({ event: 'login_verify', result: 'invalid_code' });
    return json({ error: 'invalid or expired code' }, 400);
  }

  if (user.role !== 'staff' && (await isFeatureFlagEnabled('service.suspended'))) {
    authEventsTotal.inc({ event: 'login_verify', result: 'service_suspended' });
    return serviceSuspendedResponse();
  }

  const trustedDevice = resolveTrustedDeviceToken(request);
  const fingerprint = trustedDevice.fingerprint;
  const trusted = user.trustedDevices ?? [];
  const fingerprintTrusted = !trustedDevice.isNewCookie && trusted.includes(fingerprint);
  if (fingerprint && !trusted.includes(fingerprint)) {
    user.trustedDevices = [...trusted, fingerprint];
    await updateUser(user);
  }

  const activeSuspension = await getActiveSuspensionForUserUuid(user.uuid);

  const now = new Date();
  const token = await startSession(user, request, { timezone: body.timezone, locale: body.locale, deviceType: body.deviceType });

  authEventsTotal.inc({ event: 'login_verify', result: 'success' });

  await notifyLogin(user, request, { timezone: body.timezone, locale: body.locale, deviceType: body.deviceType }, { sendEmail: !fingerprintTrusted });

  const policyStatus = await getPolicyStatus(user);

  const verifyResponse = await attachSessionCookies(
    user,
    request,
    token,
    json({
      user: await toSelfUser(user),
      suspension: activeSuspension,
      policyStatus,
      expiresAt: getExpiryDate(now),
      hasPasskeys: (await countPasskeysForUser(user.uuid)) > 0,
    }),
  );
  return trustedDevice.isNewCookie ? withSetCookies(verifyResponse, [buildTrustedDeviceCookie(trustedDevice.token)]) : verifyResponse;
}

const handleMe = requireAuth(async (request, user) => {
  const activeSuspension = getCachedActiveSuspension(request) ?? await getActiveSuspensionForUserUuid(user.uuid);
  const policyStatus = await getPolicyStatus(user);

  return json({
    user: await toSelfUser(user),
    suspension: activeSuspension,
    policyStatus,
  });
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true, allowDuringServiceSuspension: true });

async function resolveValidJarAccounts(jarId: string) {
  const jar = await getBrowserJar(jarId);
  if (!jar || jar.entries.length === 0) return [];

  const now = Date.now();
  const valid: Array<{ sessionId: string; userUuid: string; expiresAt: Date; user: User }> = [];
  for (const entry of jar.entries) {
    const session = await getSessionById(entry.sessionId);
    if (!session || session.expiresAt.getTime() <= now) {
      await removeUserFromBrowserJar(jarId, entry.userUuid);
      continue;
    }
    const accountUser = await getUserFromUuid(entry.userUuid);
    if (!accountUser) {
      await removeUserFromBrowserJar(jarId, entry.userUuid);
      continue;
    }
    valid.push({
      sessionId: session.id,
      userUuid: accountUser.uuid,
      expiresAt: session.expiresAt,
      user: accountUser,
    });
  }
  return valid;
}

async function rotateToNextJarAccount(jarId: string | null): Promise<{ nextUserUuid: string | null; cookies: string[] }> {
  if (!jarId) {
    return { nextUserUuid: null, cookies: [buildSessionCookie(null)] };
  }
  const remaining = await resolveValidJarAccounts(jarId);
  const next = remaining[0];
  if (!next) {
    await clearBrowserJar(jarId);
    return { nextUserUuid: null, cookies: [buildSessionCookie(null), buildJarCookie(null)] };
  }
  const newToken = randomBytes(32).toString('hex');
  await rotateSessionToken(next.sessionId, hashToken(newToken), new Date());
  return {
    nextUserUuid: next.userUuid,
    cookies: [buildSessionCookie(newToken)],
  };
}

const handleLogout = requireAuth(async (request, user) => {
  await endCurrentSession(request);
  const jarId = getCookie(request, JAR_COOKIE_NAME);
  if (jarId) await removeUserFromBrowserJar(jarId, user.uuid);
  const { nextUserUuid, cookies } = await rotateToNextJarAccount(jarId);
  authEventsTotal.inc({ event: 'logout', result: 'success' });
  return withSetCookies(json({ switchedToUserUuid: nextUserUuid }), cookies);
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true, allowDuringServiceSuspension: true });

const handleLogoutAll = requireAuth(async (request, user) => {
  await endAllSessions(user);
  const jarId = getCookie(request, JAR_COOKIE_NAME);
  if (jarId) await removeUserFromBrowserJar(jarId, user.uuid);
  const { nextUserUuid, cookies } = await rotateToNextJarAccount(jarId);
  authEventsTotal.inc({ event: 'logout_all', result: 'success' });
  return withSetCookies(json({ switchedToUserUuid: nextUserUuid }), cookies);
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true, allowDuringServiceSuspension: true });

const handleListAccounts = async (request: Request) => {
  const jarId = getCookie(request, JAR_COOKIE_NAME);
  if (!jarId) {
    return json({ activeUserUuid: null, accounts: [] });
  }
  const [activeUser, valid] = await Promise.all([
    getUserFromRequest(request),
    resolveValidJarAccounts(jarId),
  ]);
  const accounts = await Promise.all(
    valid.map(async (entry) => ({
      user: await toPublicUser(entry.user),
      expiresAt: entry.expiresAt,
    })),
  );
  return json({
    activeUserUuid: activeUser?.uuid ?? null,
    accounts,
  });
};

const handleSwitchAccount = async (request: Request) => {
  const body = await readJsonBody<{ userUuid?: unknown }>(request);
  const targetUserUuid = typeof body?.userUuid === 'string' ? body.userUuid.trim() : '';
  if (!targetUserUuid) {
    return json({ error: 'userUuid is required' }, 400);
  }

  const jarId = getCookie(request, JAR_COOKIE_NAME);
  if (!jarId) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const valid = await resolveValidJarAccounts(jarId);
  const target = valid.find((entry) => entry.userUuid === targetUserUuid);
  if (!target) {
    return json({ error: 'Account session not found or expired' }, 401);
  }

  if (target.user.role !== 'staff' && (await isFeatureFlagEnabled('service.suspended'))) {
    return serviceSuspendedResponse();
  }

  const newToken = randomBytes(32).toString('hex');
  await rotateSessionToken(target.sessionId, hashToken(newToken), new Date());
  const policyStatus = await getPolicyStatus(target.user);

  return withSetCookies(
    json({
      user: await toSelfUser(target.user),
      policyStatus,
    }),
    [buildSessionCookie(newToken)],
  );
};

const handleLogoutOthers = requireAuth(async (request, user) => {
  await endOtherSessions(user, request);
  authEventsTotal.inc({ event: 'logout_others', result: 'success' });
  return new Response(null, { status: 204 });
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true });

const handleAcceptPolicies = requireAuth(async (_request, user) => {
  const policyVersions = await getPolicyVersions();
  if (!policyVersions) {
    authEventsTotal.inc({ event: 'policy_accept', result: 'error' });
    return json({ error: POLICY_FETCH_ERROR }, 503);
  }

  user.policyAgreements = {
    tos: policyVersions.tos,
    privacy: policyVersions.privacy,
  };
  await updateUser(user);
  authEventsTotal.inc({ event: 'policy_accept', result: 'success' });

  const policyStatus = await getPolicyStatus(user);

  return json({ user: await toSelfUser(user), policyStatus });
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true });

const handleChangePassword = requireAuth(async (request, user) => {
  const ipCheck = await passwordVerifyLimiter.check(`ip:${getClientIp(request)}`);
  const userCheck = await passwordVerifyLimiter.check(`user:${user.uuid}`);
  if (!ipCheck.allowed || !userCheck.allowed) {
    authEventsTotal.inc({ event: 'password_change', result: 'rate_limited' });
    return tooManyRequests(Math.max(ipCheck.retryAfterMs, userCheck.retryAfterMs));
  }

  const body = await readJsonBody<AuthPayload>(request);

  const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : undefined;
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : undefined;

  if (!currentPassword) {
    authEventsTotal.inc({ event: 'password_change', result: 'invalid' });
    return json({ error: 'current password is required' }, 400);
  }

  if (!newPassword) {
    authEventsTotal.inc({ event: 'password_change', result: 'invalid' });
    return json({ error: 'new password is required' }, 400);
  }

  if (!(await verifyPassword(currentPassword, user.auth.passwordHash))) {
    authEventsTotal.inc({ event: 'password_change', result: 'invalid_credentials' });
    return json({ error: 'invalid current password' }, 401);
  }

  const passwordValidationErrors = getPasswordValidationErrors(newPassword);
  if (passwordValidationErrors.length > 0) {
    authEventsTotal.inc({ event: 'password_change', result: 'invalid' });
    return json({ error: passwordValidationErrors[0] }, 400);
  }

  await changeUserPassword(user, newPassword);
  authEventsTotal.inc({ event: 'password_change', result: 'success' });

  return new Response(null, { status: 204 });
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true });

const handleDeleteAccount = requireAuth(async (request, user) => {
  const ipCheck = await passwordVerifyLimiter.check(`ip:${getClientIp(request)}`);
  const userCheck = await passwordVerifyLimiter.check(`user:${user.uuid}`);
  if (!ipCheck.allowed || !userCheck.allowed) {
    authEventsTotal.inc({ event: 'account_delete', result: 'rate_limited' });
    return tooManyRequests(Math.max(ipCheck.retryAfterMs, userCheck.retryAfterMs));
  }

  const body = await readJsonBody<AuthPayload>(request);

  if (!body?.password) {
    authEventsTotal.inc({ event: 'account_delete', result: 'invalid' });
    return json({ error: 'password is required' }, 400);
  }

  if (!(await verifyPassword(body.password, user.auth.passwordHash))) {
    authEventsTotal.inc({ event: 'account_delete', result: 'invalid_credentials' });
    return json({ error: 'invalid password' }, 401);
  }

  await deleteUserAccount(user);
  authEventsTotal.inc({ event: 'account_delete', result: 'success' });

  return new Response(null, { status: 204 });
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true });

export { handleRegister, handleLogin, handleVerifyLogin, handleMe, handleLogout, handleLogoutAll, handleLogoutOthers, handleListAccounts, handleSwitchAccount, handleAcceptPolicies, handleChangePassword, handleDeleteAccount };
