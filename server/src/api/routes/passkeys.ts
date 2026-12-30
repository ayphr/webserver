import type {
  PasskeyAuthenticationOptionsRequest,
  PasskeyAuthenticationRequest,
  PasskeyRegistrationOptionsRequest,
  PasskeyRegistrationRequest,
  PasskeyRenameRequest,
  User,
} from '@common';
import { json, readJsonBody } from '../../lib/http';
import { getActiveSuspensionForUserUuid, updateUser } from '../../lib/db';
import { deletePasskey, listPasskeysForUser, renamePasskey } from '../../lib/db/passkeys';
import { notifyLogin } from '../../lib/notifications';
import { getPolicyStatus } from '../../lib/policies';
import { toSelfUser } from '../../lib/user';
import { getClientIp } from '../../lib/requestContext';
import { createRateLimiter, tooManyRequests } from '../../lib/rateLimit';
import { authEventsTotal } from '../../lib/metrics';
import { buildNotificationEmail, sendEmail } from '../../lib/email';
import { createLogger } from '../../lib/logger';
import {
  buildAuthenticationOptions,
  buildRegistrationOptions,
  PasskeyError,
  sanitizePasskeyName,
  toPasskeySummary,
  verifyAuthentication,
  verifyRegistration,
} from '../../lib/passkeyService';

const log = createLogger('passkeys');
import { isFeatureFlagEnabled, serviceSuspendedResponse } from '../../lib/featureFlags';
import { attachSessionCookies, getExpiryDate, requireAuth, startSession } from '../auth';
import { resolveTrustedDeviceToken } from './auth';
import { buildTrustedDeviceCookie, withSetCookies } from '../../lib/cookies';

const passkeyOptionsLimiter = createRateLimiter(15 * 60 * 1000, 20, 'passkey-options');
const passkeyVerifyLimiter = createRateLimiter(15 * 60 * 1000, 20, 'passkey-verify');
const passkeyPasswordLimiter = createRateLimiter(15 * 60 * 1000, 10, 'passkey-password');
const guardOptions = { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true };

function passkeyFailure(error: unknown, event: 'passkey_register' | 'passkey_login'): Response {
  if (error instanceof PasskeyError) {
    authEventsTotal.inc({
      event,
      result: error.status === 401 ? 'invalid_credentials' : error.status === 503 ? 'unavailable' : 'invalid',
    });
    return json({ error: error.message }, error.status);
  }
  throw error;
}

async function completePasskeyLogin(user: User, request: Request, body: PasskeyAuthenticationRequest) {
  const activeSuspension = await getActiveSuspensionForUserUuid(user.uuid);
  const trustedDevice = resolveTrustedDeviceToken(request);
  const fingerprint = trustedDevice.fingerprint;
  const trusted = user.trustedDevices ?? [];
  const fingerprintTrusted = !trustedDevice.isNewCookie && trusted.includes(fingerprint);

  if (fingerprint && !fingerprintTrusted) {
    user.trustedDevices = [...trusted, fingerprint];
    await updateUser(user);
  }

  const now = new Date();
  const token = await startSession(user, request, {
    timezone: body.timezone,
    locale: body.locale,
    deviceType: body.deviceType,
  });

  authEventsTotal.inc({ event: 'passkey_login', result: 'success' });

  await notifyLogin(
    user,
    request,
    { timezone: body.timezone, locale: body.locale, deviceType: body.deviceType },
    { sendEmail: !fingerprintTrusted },
  );

  const policyStatus = await getPolicyStatus(user);

  const response = await attachSessionCookies(
    user,
    request,
    token,
    json({
      user: await toSelfUser(user),
      suspension: activeSuspension,
      policyStatus,
      expiresAt: getExpiryDate(now),
      hasPasskeys: true,
    }),
  );
  return trustedDevice.isNewCookie ? withSetCookies(response, [buildTrustedDeviceCookie(trustedDevice.token)]) : response;
}

const handlePasskeysList = requireAuth(
  async (_request, user) => json({
    passkeys: (await listPasskeysForUser(user.uuid)).map(toPasskeySummary),
  }),
  guardOptions,
);

const handlePasskeyRegistrationOptions = requireAuth(async (request, user) => {
  const ipCheck = await passkeyOptionsLimiter.check(`ip:${getClientIp(request)}`);
  if (!ipCheck.allowed) {
    authEventsTotal.inc({ event: 'passkey_register', result: 'rate_limited' });
    return tooManyRequests(ipCheck.retryAfterMs);
  }

  const passwordIpCheck = await passkeyPasswordLimiter.check(`ip:${getClientIp(request)}`);
  const passwordUserCheck = await passkeyPasswordLimiter.check(`user:${user.uuid}`);
  if (!passwordIpCheck.allowed || !passwordUserCheck.allowed) {
    authEventsTotal.inc({ event: 'passkey_register', result: 'rate_limited' });
    return tooManyRequests(Math.max(passwordIpCheck.retryAfterMs, passwordUserCheck.retryAfterMs));
  }

  const body = await readJsonBody<PasskeyRegistrationOptionsRequest>(request);
  if (typeof body?.password !== 'string' || !body.password) {
    return json({ error: 'password is required' }, 400);
  }

  try {
    return json(await buildRegistrationOptions(user, body.password));
  } catch (error) {
    return passkeyFailure(error, 'passkey_register');
  }
}, guardOptions);

const handlePasskeyRegistrationVerify = requireAuth(async (request, user) => {
  const check = await passkeyVerifyLimiter.check(`ip:${getClientIp(request)}`);
  if (!check.allowed) {
    authEventsTotal.inc({ event: 'passkey_register', result: 'rate_limited' });
    return tooManyRequests(check.retryAfterMs);
  }

  const body = await readJsonBody<PasskeyRegistrationRequest>(request);
  if (!body?.challengeId || !body.response) {
    return json({ error: 'challengeId and response are required' }, 400);
  }

  try {
    const passkey = await verifyRegistration(user, body);
    authEventsTotal.inc({ event: 'passkey_register', result: 'success' });
    if (user.email) {
      try {
        const content = buildNotificationEmail({
          subject: 'A new passkey was added to your Ayphr account',
          heading: 'Passkey added',
          intro: 'A new passkey was just added to your Ayphr account.',
          lines: passkey.name ? [`Passkey: ${passkey.name}`] : undefined,
        });
        await sendEmail({
          to: user.email,
          subject: content.subject,
          html: content.html,
          text: content.text,
        });
      } catch (emailError) {
        log.warn({ error: emailError, userUuid: user.uuid }, 'failed to send passkey added email');
      }
    }
    return json({ passkey }, 201);
  } catch (error) {
    return passkeyFailure(error, 'passkey_register');
  }
}, guardOptions);

const handlePasskeyRename = requireAuth(async (request, user, params) => {
  const id = params.id;
  if (!id) return json({ error: 'passkey not found' }, 404);

  const body = await readJsonBody<PasskeyRenameRequest>(request);
  if (typeof body?.name !== 'string' || !body.name.trim()) {
    return json({ error: 'name is required' }, 400);
  }

  const renamed = await renamePasskey(id, user.uuid, sanitizePasskeyName(body.name));
  if (!renamed) return json({ error: 'passkey not found' }, 404);
  return new Response(null, { status: 204 });
}, guardOptions);

const handlePasskeyDelete = requireAuth(async (_request, user, params) => {
  const id = params.id;
  if (!id) return json({ error: 'passkey not found' }, 404);

  const deleted = await deletePasskey(id, user.uuid);
  if (!deleted) return json({ error: 'passkey not found' }, 404);
  if (user.email) {
    try {
      const content = buildNotificationEmail({
        subject: 'A passkey was removed from your Ayphr account',
        heading: 'Passkey removed',
        intro: 'A passkey was just removed from your Ayphr account.',
      });
      await sendEmail({
        to: user.email,
        subject: content.subject,
        html: content.html,
        text: content.text,
      });
    } catch (emailError) {
      log.warn({ error: emailError, userUuid: user.uuid }, 'failed to send passkey removed email');
    }
  }
  return new Response(null, { status: 204 });
}, guardOptions);

const handlePasskeyLoginOptions = async (request: Request) => {
  const check = await passkeyOptionsLimiter.check(`ip:${getClientIp(request)}`);
  if (!check.allowed) {
    authEventsTotal.inc({ event: 'passkey_login', result: 'rate_limited' });
    return tooManyRequests(check.retryAfterMs);
  }

  const body = await readJsonBody<PasskeyAuthenticationOptionsRequest>(request);
  try {
    return json(await buildAuthenticationOptions(body?.identifier));
  } catch (error) {
    return passkeyFailure(error, 'passkey_login');
  }
};

const handlePasskeyLoginVerify = async (request: Request) => {
  const check = await passkeyVerifyLimiter.check(`ip:${getClientIp(request)}`);
  if (!check.allowed) {
    authEventsTotal.inc({ event: 'passkey_login', result: 'rate_limited' });
    return tooManyRequests(check.retryAfterMs);
  }

  const body = await readJsonBody<PasskeyAuthenticationRequest>(request);
  if (!body?.challengeId || !body.response) {
    return json({ error: 'challengeId and response are required' }, 400);
  }

  try {
    const user = await verifyAuthentication(body);
    if (user.role !== 'staff' && (await isFeatureFlagEnabled('service.suspended'))) {
      return serviceSuspendedResponse();
    }
    return await completePasskeyLogin(user, request, body);
  } catch (error) {
    return passkeyFailure(error, 'passkey_login');
  }
};

export {
  handlePasskeysList,
  handlePasskeyRegistrationOptions,
  handlePasskeyRegistrationVerify,
  handlePasskeyRename,
  handlePasskeyDelete,
  handlePasskeyLoginOptions,
  handlePasskeyLoginVerify,
};
