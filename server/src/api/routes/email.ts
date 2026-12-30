import { isDuplicateKeyError, json, readValidatedJsonBody } from '../../lib/http';
import { requireAuth, verifyPassword, createPasswordHash, endAllSessions } from '../auth';
import {
  getUserByEmail,
  getUserFromUsername,
  updateUser,
} from '../../lib/db';
import {
  getCollection,
  invalidateUserCache,
  trackMongoOperation,
  USERS_COLLECTION,
} from '../../lib/db/internal';
import { invalidateAuthEntries } from '../../lib/authCache';
import type { User } from '@common';
import { optionalString, requireJsonObject, type JsonObject } from '@common';
import { toSelfUser } from '../../lib/user';
import { getPasswordValidationErrors } from '@common/utils/password';
import { normalizeEmail, getEmailValidationError } from '@common/utils/email';
import { getClientIp } from '../../lib/requestContext';
import { createRateLimiter, tooManyRequests } from '../../lib/rateLimit';
import { authEventsTotal } from '../../lib/metrics';
import { verifyEmailCode, sendEmailCode, buildNotificationEmail, sendEmail } from '../../lib/email';
import { notifyUser } from '../../lib/notifications';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';

type EmailPayload = JsonObject & {
  email?: string;
  code?: string;
  identifier?: string;
  currentPassword?: string;
  newPassword?: string;
};

function validateEmailPayload(value: unknown): EmailPayload {
  const body = requireJsonObject(value);
  return {
    ...body,
    email: optionalString(body, 'email', { maxLength: 254 }),
    code: optionalString(body, 'code', { maxLength: 32 }),
    identifier: optionalString(body, 'identifier', { maxLength: 254 }),
    currentPassword: optionalString(body, 'currentPassword', { maxLength: 256, trim: false }),
    newPassword: optionalString(body, 'newPassword', { maxLength: 256, trim: false }),
  };
}

function resolveUser(identifier: string): Promise<User | null> {
  const trimmed = identifier.trim();
  if (trimmed.includes('@')) {
    return getUserByEmail(normalizeEmail(trimmed));
  }
  return getUserFromUsername(trimmed);
}

const FORGOT_PASSWORD_MESSAGE = 'If an account exists with that email, a code has been sent to it';

const emailCodeRequestLimiter = createRateLimiter(15 * 60 * 1000, 10, 'email-code-request');
const passwordForgotLimiter = createRateLimiter(15 * 60 * 1000, 5, 'password-forgot');
const passwordForgotUserLimiter = createRateLimiter(15 * 60 * 1000, 3, 'password-forgot-user');
const passwordResetLimiter = createRateLimiter(15 * 60 * 1000, 10, 'password-reset');

async function handleRequestEmailCode(request: Request) {
  if (!(await isFeatureFlagEnabled('auth.signUpsEnabled'))) {
    authEventsTotal.inc({ event: 'email_code', result: 'disabled' });
    return featureFlagDisabledResponse('auth.signUpsEnabled');
  }

  const ipCheck = await emailCodeRequestLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) {
    authEventsTotal.inc({ event: 'email_code', result: 'rate_limited' });
    return tooManyRequests(ipCheck.retryAfterMs);
  }

  const parsed = await readValidatedJsonBody(request, validateEmailPayload);
  if ('error' in parsed) return parsed.error;
  const body = parsed.value;

  const email = body.email ? normalizeEmail(body.email) : '';
  const emailError = getEmailValidationError(email);
  if (emailError) {
    authEventsTotal.inc({ event: 'email_code', result: 'invalid' });
    return json({ error: emailError }, 400);
  }

  const existing = await getUserByEmail(email);
  if (existing) {
    authEventsTotal.inc({ event: 'email_code', result: 'conflict' });
    return json({ error: 'email is already registered' }, 409);
  }

  const result = await sendEmailCode({ email, purpose: 'register' });
  switch (result.status) {
    case 'sent':
      authEventsTotal.inc({ event: 'email_code', result: 'sent' });
      return json({ expiresAt: result.expiresAt }, 201);
    case 'rate_limited':
      authEventsTotal.inc({ event: 'email_code', result: 'rate_limited' });
      return tooManyRequests(result.retryAfterMs);
    case 'not_configured':
      authEventsTotal.inc({ event: 'email_code', result: 'error' });
      return json({ error: 'email delivery is not configured, please try again later' }, 503);
    case 'send_failed':
      authEventsTotal.inc({ event: 'email_code', result: 'error' });
      return json({ error: 'failed to send email, please try again later' }, 502);
  }
}

async function handleForgotPassword(request: Request) {
  const ipCheck = await passwordForgotLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) {
    authEventsTotal.inc({ event: 'password_forgot', result: 'rate_limited' });
    return tooManyRequests(ipCheck.retryAfterMs);
  }

  const parsed = await readValidatedJsonBody(request, validateEmailPayload);
  if ('error' in parsed) return parsed.error;
  const body = parsed.value;

  const identifier = body.identifier?.trim();
  if (!identifier) {
    authEventsTotal.inc({ event: 'password_forgot', result: 'invalid' });
    return json({ error: 'email or username is required' }, 400);
  }

  const userCheck = await passwordForgotUserLimiter.check(`id:${identifier.toLowerCase()}`);
  if (!userCheck.allowed) {
    authEventsTotal.inc({ event: 'password_forgot', result: 'rate_limited' });
    return tooManyRequests(userCheck.retryAfterMs);
  }

  const user = await resolveUser(identifier);
  if (user?.email && user.emailVerifiedAt) {
    const result = await sendEmailCode({ email: user.email, purpose: 'reset', userUuid: user.uuid });
    switch (result.status) {
      case 'sent':
        authEventsTotal.inc({ event: 'password_forgot', result: 'sent' });
        return json({
          message: FORGOT_PASSWORD_MESSAGE,
          expiresAt: result.expiresAt,
        }, 200);
      case 'rate_limited':
        authEventsTotal.inc({ event: 'password_forgot', result: 'rate_limited' });
        return tooManyRequests(result.retryAfterMs);
      case 'not_configured':
        authEventsTotal.inc({ event: 'password_forgot', result: 'error' });
        return json({ error: 'email delivery is not configured, please try again later' }, 503);
      case 'send_failed':
        authEventsTotal.inc({ event: 'password_forgot', result: 'error' });
        return json({ error: 'failed to send email, please try again later' }, 502);
    }
  }

  authEventsTotal.inc({ event: 'password_forgot', result: 'not_found' });
  return json({ message: FORGOT_PASSWORD_MESSAGE }, 200);
}

async function handleResetPassword(request: Request) {
  const ipCheck = await passwordResetLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) {
    authEventsTotal.inc({ event: 'password_reset', result: 'rate_limited' });
    return tooManyRequests(ipCheck.retryAfterMs);
  }

  const parsed = await readValidatedJsonBody(request, validateEmailPayload);
  if ('error' in parsed) return parsed.error;
  const body = parsed.value;

  const identifier = body.identifier?.trim();
  const code = body.code?.trim();
  const newPassword = body.newPassword;

  if (!identifier || !code || !newPassword) {
    authEventsTotal.inc({ event: 'password_reset', result: 'invalid' });
    return json({ error: 'email or username, code, and new password are required' }, 400);
  }

  const user = await resolveUser(identifier);
  if (!user?.email || !user.emailVerifiedAt) {
    authEventsTotal.inc({ event: 'password_reset', result: 'invalid' });
    return json({ error: 'invalid or expired code' }, 400);
  }

  const passwordErrors = getPasswordValidationErrors(newPassword);
  if (passwordErrors.length > 0) {
    authEventsTotal.inc({ event: 'password_reset', result: 'invalid' });
    return json({ error: passwordErrors[0] }, 400);
  }

  const verifyResult = await verifyEmailCode({ email: user.email, purpose: 'reset', code, userUuid: user.uuid });
  if (verifyResult.status !== 'verified') {
    authEventsTotal.inc({ event: 'password_reset', result: 'invalid_code' });
    return json({ error: 'invalid or expired code' }, 400);
  }

  user.auth.passwordHash = await createPasswordHash(newPassword);
  user.trustedDevices = [];
  await updateUser(user);
  await endAllSessions(user);

  authEventsTotal.inc({ event: 'password_reset', result: 'success' });

  await notifyUser({
    userUuid: user.uuid,
    type: 'security',
    title: 'Your password was reset',
    message: 'The password for your account was reset and all devices were signed out.',
    link: '/dashboard/settings',
  });

  if (user.email) {
    const template = buildNotificationEmail({
      subject: 'Your Ayphr password was reset',
      heading: 'Password reset',
      intro: 'The password for your Ayphr account was just reset.',
      lines: ['If you made this change, no further action is needed.'],
    });
    void sendEmail({ to: user.email, subject: template.subject, html: template.html, text: template.text });
  }

  return new Response(null, { status: 204 });
}

const handleEmailChangeRequest = requireAuth(async (request, user) => {
  const parsed = await readValidatedJsonBody(request, validateEmailPayload);
  if ('error' in parsed) return parsed.error;
  const body = parsed.value;

  const email = body.email ? normalizeEmail(body.email) : '';
  const currentPassword = body.currentPassword;

  const emailError = getEmailValidationError(email);
  if (emailError) {
    authEventsTotal.inc({ event: 'email_change', result: 'invalid' });
    return json({ error: emailError }, 400);
  }

  if (!currentPassword) {
    authEventsTotal.inc({ event: 'email_change', result: 'invalid' });
    return json({ error: 'current password is required' }, 400);
  }

  if (!(await verifyPassword(currentPassword, user.auth.passwordHash))) {
    authEventsTotal.inc({ event: 'email_change', result: 'invalid_credentials' });
    return json({ error: 'invalid current password' }, 401);
  }

  if (email === user.email) {
    authEventsTotal.inc({ event: 'email_change', result: 'invalid' });
    return json({ error: 'this is already your email' }, 400);
  }

  const existing = await getUserByEmail(email);
  if (existing && existing.uuid !== user.uuid) {
    authEventsTotal.inc({ event: 'email_change', result: 'conflict' });
    return json({ error: 'email is already registered' }, 409);
  }

  const result = await sendEmailCode({ email, purpose: 'change', userUuid: user.uuid });
  switch (result.status) {
    case 'sent':
      authEventsTotal.inc({ event: 'email_change', result: 'sent' });
      return json({ expiresAt: result.expiresAt }, 200);
    case 'rate_limited':
      authEventsTotal.inc({ event: 'email_change', result: 'rate_limited' });
      return tooManyRequests(result.retryAfterMs);
    case 'not_configured':
      authEventsTotal.inc({ event: 'email_change', result: 'error' });
      return json({ error: 'email delivery is not configured, please try again later' }, 503);
    case 'send_failed':
      authEventsTotal.inc({ event: 'email_change', result: 'error' });
      return json({ error: 'failed to send email, please try again later' }, 502);
  }
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true });

export type UserUpdateCollection = {
  findOneAndUpdate(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<User | null>;
};

export type EmailConfirmDeps = {
  findByEmail: (email: string) => Promise<User | null>;
  users: () => Promise<UserUpdateCollection>;
  invalidateUser: (uuid: string) => Promise<void>;
  invalidateAuth: () => Promise<void>;
};

export type EmailConfirmResult =
  | { kind: 'ok'; user: User }
  | { kind: 'conflict' }
  | { kind: 'stale' };

const defaultEmailConfirmDeps: EmailConfirmDeps = {
  findByEmail: getUserByEmail,
  users: async () => await getCollection('users') as unknown as UserUpdateCollection,
  invalidateUser: invalidateUserCache,
  invalidateAuth: invalidateAuthEntries,
};

/**
 * Re-checks global email uniqueness, then claims the update with a conditional
 * findOneAndUpdate. The unique index remains the final arbiter: a concurrent
 * registration that wins the race surfaces as a duplicate key (409), never as
 * a successful overwrite of another account's address.
 */
export async function confirmEmailChange(
  user: User,
  email: string,
  deps: EmailConfirmDeps = defaultEmailConfirmDeps,
): Promise<EmailConfirmResult> {
  const existing = await deps.findByEmail(email);
  if (existing && existing.uuid !== user.uuid) return { kind: 'conflict' };

  try {
    const users = await deps.users();
    trackMongoOperation('findOneAndUpdate', USERS_COLLECTION);
    const updated = await users.findOneAndUpdate(
      {
        uuid: user.uuid,
        $or: [
          { email: { $exists: false } },
          { email: user.email ?? null },
        ],
      },
      {
        $set: {
          email,
          emailVerifiedAt: new Date(),
          trustedDevices: [],
        },
      },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    if (!updated) return { kind: 'stale' };

    await deps.invalidateUser(user.uuid);
    await deps.invalidateAuth();
    return { kind: 'ok', user: updated };
  } catch (error) {
    if (isDuplicateKeyError(error)) return { kind: 'conflict' };
    throw error;
  }
}

const handleEmailConfirm = requireAuth(async (request, user) => {
  const parsed = await readValidatedJsonBody(request, validateEmailPayload);
  if ('error' in parsed) return parsed.error;
  const body = parsed.value;

  const email = body.email ? normalizeEmail(body.email) : '';
  const code = body.code?.trim();

  const emailError = getEmailValidationError(email);
  if (emailError) {
    authEventsTotal.inc({ event: 'email_confirm', result: 'invalid' });
    return json({ error: emailError }, 400);
  }
  if (!code) {
    authEventsTotal.inc({ event: 'email_confirm', result: 'invalid' });
    return json({ error: 'code is required' }, 400);
  }

  const verifyResult = await verifyEmailCode({ email, purpose: 'change', code, userUuid: user.uuid });
  if (verifyResult.status !== 'verified') {
    authEventsTotal.inc({ event: 'email_confirm', result: 'invalid_code' });
    return json({ error: 'invalid or expired code' }, 400);
  }

  const previousEmail = user.email && user.email !== email ? user.email : null;

  const result = await confirmEmailChange(user, email);
  if (result.kind === 'conflict') {
    authEventsTotal.inc({ event: 'email_confirm', result: 'conflict' });
    return json({ error: 'email is already registered' }, 409);
  }
  if (result.kind === 'stale') {
    authEventsTotal.inc({ event: 'email_confirm', result: 'conflict' });
    return json({ error: 'email changed concurrently; request a new verification code' }, 409);
  }

  Object.assign(user, {
    email: result.user.email,
    emailVerifiedAt: result.user.emailVerifiedAt,
    trustedDevices: result.user.trustedDevices,
  });

  authEventsTotal.inc({ event: 'email_confirm', result: 'success' });

  await notifyUser({
    userUuid: user.uuid,
    type: 'security',
    title: 'Your email address was changed',
    message: `Your account email address is now ${email}.`,
    link: '/dashboard/settings',
  });

  if (previousEmail) {
    const template = buildNotificationEmail({
      subject: 'Your Ayphr email was changed',
      heading: 'Email changed',
      intro: 'The email address on your Ayphr account was just changed.',
      lines: [`Your new email address is ${email}.`],
    });
    void sendEmail({ to: previousEmail, subject: template.subject, html: template.html, text: template.text });
  }

  const welcome = buildNotificationEmail({
    subject: 'Your Ayphr email is confirmed',
    heading: 'Email confirmed',
    intro: 'Your email address has been confirmed for your Ayphr account.',
    lines: ['You can now use this address for account recovery.'],
  });
  void sendEmail({ to: email, subject: welcome.subject, html: welcome.html, text: welcome.text });

  return json({ user: await toSelfUser(user) }, 200);
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true });

export {
  handleRequestEmailCode,
  handleForgotPassword,
  handleResetPassword,
  handleEmailChangeRequest,
  handleEmailConfirm,
};