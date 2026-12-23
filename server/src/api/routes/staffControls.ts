import {
  SYSTEM_CONTROL_KEYS,
  type SystemControlKey,
  type SystemControlsPayload,
  type UpdateSystemControlRequest,
} from '@common';
import { json, readJsonBody } from '../../lib/http';
import { sendEmailCode, verifyEmailCode } from '../../lib/email';
import { countPasskeysForUser } from '../../lib/db/passkeys';
import { getClientIp } from '../../lib/requestContext';
import { createRateLimiter, tooManyRequests } from '../../lib/rateLimit';
import { createLogger } from '../../lib/logger';
import {
  buildReauthenticationOptions,
  PasskeyError,
  verifyReauthentication,
} from '../../lib/passkeyService';
import { getSystemControls, updateSystemControl } from '../../lib/systemControls';
import { publishSystemControlsUpdate } from '../../lib/systemControlsRealtime';
import { requireRole } from '../auth';

const log = createLogger('staff-controls');
const controlsVerifyEmailLimiter = createRateLimiter(15 * 60 * 1000, 10, 'staff-controls-email');
const controlsVerifyPasskeyLimiter = createRateLimiter(15 * 60 * 1000, 20, 'staff-controls-passkey');
const controlsUpdateLimiter = createRateLimiter(15 * 60 * 1000, 20, 'staff-controls-update');

const isControlKey = (value: unknown): value is SystemControlKey =>
  typeof value === 'string' && (SYSTEM_CONTROL_KEYS as readonly string[]).includes(value);

async function buildPayload(userUuid: string, bypassCache = false): Promise<SystemControlsPayload> {
  const [controls, passkeyCount] = await Promise.all([
    getSystemControls({ bypassCache }),
    countPasskeysForUser(userUuid),
  ]);
  return {
    controls,
    hasPasskeys: passkeyCount > 0,
  };
}

export const handleSystemControlsStatus = async () => {
  const controls = await getSystemControls();
  return json({
    controls: {
      globalSignUpsEnabled: controls.globalSignUpsEnabled,
      irisEnabled: controls.irisEnabled,
      queriesEnabled: controls.queriesEnabled,
      automationsEnabled: controls.automationsEnabled,
      globalServiceSuspension: controls.globalServiceSuspension,
      ...(controls.updatedAt ? { updatedAt: controls.updatedAt } : {}),
    },
  });
};

export const handleStaffControlsGet = requireRole('staff', async (_request, user) => {
  return json(await buildPayload(user.uuid, true));
});

export const handleStaffControlsSendEmailCode = requireRole('staff', async (request, user) => {
  if (!user.email) {
    return json({ error: 'A verified email address is required for email verification.' }, 400);
  }

  const check = await controlsVerifyEmailLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) {
    return tooManyRequests(check.retryAfterMs);
  }

  const result = await sendEmailCode({
    email: user.email,
    purpose: 'staff_control',
    userUuid: user.uuid,
  });
  switch (result.status) {
    case 'sent':
      return json({ sent: true, email: user.email, expiresAt: result.expiresAt.toISOString() });
    case 'rate_limited':
      return tooManyRequests(result.retryAfterMs);
    case 'not_configured':
      return json({ error: 'Email delivery is not configured, please try again later.' }, 503);
    case 'send_failed':
    default:
      return json({ error: 'Could not send verification code.' }, 502);
  }
});

export const handleStaffControlsPasskeyOptions = requireRole('staff', async (request, user) => {
  const check = await controlsVerifyPasskeyLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) {
    return tooManyRequests(check.retryAfterMs);
  }

  try {
    return json(await buildReauthenticationOptions(user));
  } catch (error) {
    if (error instanceof PasskeyError) {
      return json({ error: error.message }, error.status);
    }
    throw error;
  }
});

export const handleStaffControlsUpdate = requireRole('staff', async (request, user) => {
  const check = await controlsUpdateLimiter.check(`user:${user.uuid}:${getClientIp(request)}`);
  if (!check.allowed) {
    return tooManyRequests(check.retryAfterMs);
  }

  const body = await readJsonBody<UpdateSystemControlRequest>(request);
  if (!body || !isControlKey(body.key) || typeof body.enabled !== 'boolean') {
    return json({ error: 'key and enabled boolean are required.' }, 400);
  }

  if (body.verificationMethod === 'email') {
    if (!user.email) {
      return json({ error: 'A verified email address is required for email verification.' }, 400);
    }
    if (typeof body.code !== 'string' || !body.code.trim()) {
      return json({ error: 'Verification code is required.' }, 400);
    }
    const verified = await verifyEmailCode({
      email: user.email,
      purpose: 'staff_control',
      code: body.code.trim(),
      userUuid: user.uuid,
    });
    if (verified.status !== 'verified') {
      return json({ error: 'Invalid or expired verification code.' }, 401);
    }
  } else if (body.verificationMethod === 'passkey') {
    if (typeof body.challengeId !== 'string' || !body.challengeId || !body.response) {
      return json({ error: 'Passkey verification is required.' }, 400);
    }
    try {
      await verifyReauthentication(user, {
        challengeId: body.challengeId,
        response: body.response,
      });
    } catch (error) {
      if (error instanceof PasskeyError) {
        return json({ error: error.message }, error.status === 503 ? 503 : 401);
      }
      throw error;
    }
  } else {
    return json({ error: 'verificationMethod must be email or passkey.' }, 400);
  }

  const controls = await updateSystemControl({
    key: body.key,
    enabled: body.enabled,
    updatedByUuid: user.uuid,
    updatedByUsername: user.username,
  });
  publishSystemControlsUpdate({
    type: 'system_controls.updated',
    controls: {
      globalSignUpsEnabled: controls.globalSignUpsEnabled,
      irisEnabled: controls.irisEnabled,
      queriesEnabled: controls.queriesEnabled,
      automationsEnabled: controls.automationsEnabled,
      globalServiceSuspension: controls.globalServiceSuspension,
      ...(controls.updatedAt ? { updatedAt: controls.updatedAt } : {}),
    },
  });
  log.info(
    {
      key: body.key,
      enabled: body.enabled,
      updatedByUuid: user.uuid,
      updatedByUsername: user.username,
      verificationMethod: body.verificationMethod,
    },
    'system control updated',
  );

  const passkeyCount = await countPasskeysForUser(user.uuid);
  return json({ controls, hasPasskeys: passkeyCount > 0 } satisfies SystemControlsPayload);
});
