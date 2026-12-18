import type { AcceptPoliciesPayload, AuthAccountsPayload, AuthMePayload, AuthResponsePayload, AuthSession, ChangePasswordRequest, DeviceVerificationRequiredPayload, EmailChangeRequest, EmailCodeSentPayload, EmailConfirmPayload, EmailConfirmRequest, LogoutPayload, PasskeyAuthenticationRequest, PasskeyListPayload, PasskeyOptionsPayload, PasskeyRegistrationPayload, PasskeyRegistrationRequest, PasswordForgotRequest, PasswordResetRequest, SessionDeviceType, SwitchAccountPayload } from '@common';
import type { RequestClient } from './client';
import {
  addStoredAccount,
  getActiveUserUuid,
  removeStoredAccount,
  setActiveUserUuid,
  setStoredAccountsSnapshot,
} from '../accounts';
import { API_PATHS, apiPath } from './generated/routes';

function getClientDeviceType(): SessionDeviceType | undefined {
  if (typeof navigator === 'undefined') return undefined;

  const userAgent = navigator.userAgent;
  const userAgentData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  const maxTouchPoints = navigator.maxTouchPoints ?? 0;

  const isTouchIpad = /Macintosh/.test(userAgent) && maxTouchPoints > 1;
  if (isTouchIpad || /iPad|Tablet|PlayBook|Silk|Kindle/i.test(userAgent)) return 'tablet';
  if (!userAgentData && /Android/i.test(userAgent) && !/Mobile/i.test(userAgent)) return 'tablet';

  const isMobile = userAgentData?.mobile ?? /Mobi|iPhone|iPod|Windows Phone|Android.*Mobile/i.test(userAgent);
  if (isMobile) return 'phone';

  if (/\b(SmartTV|Smart-TV|HbbTV|NetCast|Viera|BRAVIA|Roku|CrKey|AppleTV|GoogleTV)\b/i.test(userAgent)) return 'tv';

  if (maxTouchPoints > 0) return 'laptop';

  return 'desktop';
}

function getClientSessionMeta() {
  if (typeof navigator === 'undefined') return {};

  let timezone: string | undefined;
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timezone = undefined;
  }

  return { timezone, locale: navigator.language, deviceType: getClientDeviceType() };
}

/** Applies a successful auth response locally and returns the public session shape. */
function persistSession(response: AuthResponsePayload): AuthSession {
  addStoredAccount(response.user, response.expiresAt);
  return {
    user: response.user,
    ...(response.suspension ? { suspension: response.suspension } : {}),
    policyStatus: response.policyStatus,
    ...(response.hasPasskeys !== undefined ? { hasPasskeys: response.hasPasskeys } : {}),
  };
}

/** Drops the current session from the in-memory account store. */
function clearLocalSession(): void {
  const userUuid = getActiveUserUuid();
  if (userUuid) removeStoredAccount(userUuid);
}

export function createAuthApi(client: RequestClient, onPoliciesAccepted?: () => void) {
  return {
    passkeys: {
      async list() {
        const response = await client.requestJson<PasskeyListPayload>(apiPath(API_PATHS.getAuthPasskeys));
        return response.passkeys;
      },
      async registrationOptions(password: string) {
        return client.requestJson<PasskeyOptionsPayload>(apiPath(API_PATHS.postAuthPasskeysRegisterOptions), {
          method: 'POST',
          body: { password },
        });
      },
      async register(input: PasskeyRegistrationRequest) {
        const response = await client.requestJson<PasskeyRegistrationPayload>(apiPath(API_PATHS.postAuthPasskeysRegisterVerify), {
          method: 'POST',
          body: input,
        });
        return response.passkey;
      },
      async authenticationOptions(identifier?: string) {
        return client.requestJson<PasskeyOptionsPayload>(apiPath(API_PATHS.postAuthPasskeysLoginOptions), {
          method: 'POST',
          auth: false,
          body: identifier ? { identifier } : {},
        });
      },
      async login(input: PasskeyAuthenticationRequest) {
        const response = await client.requestJson<AuthResponsePayload>(apiPath(API_PATHS.postAuthPasskeysLoginVerify), {
          method: 'POST',
          auth: false,
          body: { ...input, ...getClientSessionMeta() },
        });
        return persistSession(response);
      },
      async rename(id: string, name: string) {
        await client.requestJson<null>(apiPath(API_PATHS.patchAuthPasskeysId, { id }), {
          method: 'PATCH',
          body: { name },
        });
      },
      async remove(id: string) {
        await client.requestJson<null>(apiPath(API_PATHS.deleteAuthPasskeysId, { id }), { method: 'DELETE' });
      },
    },
    async register(input: { username: string; password: string; email: string; code: string; country?: string; acceptPolicies: boolean }) {
      const response = await client.requestJson<AuthResponsePayload>(apiPath(API_PATHS.postAuthRegister), {
        method: 'POST',
        auth: false,
        body: { ...input, ...getClientSessionMeta() },
      });

      return persistSession(response);
    },
    async login(input: { username: string; password: string }) {
      const response = await client.requestJson<AuthResponsePayload | DeviceVerificationRequiredPayload>(apiPath(API_PATHS.postAuthLogin), {
        method: 'POST',
        auth: false,
        body: { ...input, ...getClientSessionMeta() },
      });

      if ('requiresDeviceVerification' in response && response.requiresDeviceVerification) {
        return { requiresDeviceVerification: true as const, expiresAt: response.expiresAt };
      }

      return persistSession(response as AuthResponsePayload);
    },
    async verifyDeviceLogin(input: { username: string; code: string }) {
      const response = await client.requestJson<AuthResponsePayload>(apiPath(API_PATHS.postAuthLoginVerify), {
        method: 'POST',
        auth: false,
        body: { ...input, ...getClientSessionMeta() },
      });

      return persistSession(response);
    },
    async requestEmailCode(input: { email: string }) {
      const response = await client.requestJson<EmailCodeSentPayload>(apiPath(API_PATHS.postAuthEmailCode), {
        method: 'POST',
        auth: false,
        body: input,
      });
      return response;
    },
    async forgotPassword(input: PasswordForgotRequest) {
      const response = await client.requestJson<{ message: string; expiresAt?: Date }>(apiPath(API_PATHS.postAuthPasswordForgot), {
        method: 'POST',
        auth: false,
        body: input,
      });
      return { message: response.message, ...(response.expiresAt ? { expiresAt: response.expiresAt } : {}) };
    },
    async resetPassword(input: PasswordResetRequest) {
      await client.requestJson<null>(apiPath(API_PATHS.postAuthPasswordReset), {
        method: 'POST',
        auth: false,
        body: input,
      });
    },
    async requestEmailChange(input: EmailChangeRequest) {
      const response = await client.requestJson<EmailCodeSentPayload>(apiPath(API_PATHS.postAuthEmailChange), {
        method: 'POST',
        body: input,
      });
      return response;
    },
    async confirmEmailChange(input: EmailConfirmRequest) {
      const response = await client.requestJson<EmailConfirmPayload>(apiPath(API_PATHS.postAuthEmailConfirm), {
        method: 'POST',
        body: input,
      });
      return response.user;
    },
    async me() {
      const response = await client.requestJson<AuthMePayload>(apiPath(API_PATHS.getAuthMe));
      return {
        user: response.user,
        suspension: response.suspension || null,
        policyStatus: response.policyStatus ?? null,
      } satisfies AuthMePayload;
    },
    async acceptPolicies() {
      const response = await client.requestJson<AcceptPoliciesPayload>(apiPath(API_PATHS.postAuthPoliciesAccept), {
        method: 'POST',
      });
      onPoliciesAccepted?.();
      return {
        user: response.user,
        policyStatus: response.policyStatus ?? null,
      };
    },
    async deleteAccount(input: { password: string }) {
      await client.requestJson<null>(apiPath(API_PATHS.deleteAuthAccount), {
        method: 'DELETE',
        body: { password: input.password },
      });
      clearLocalSession();
    },
    async changePassword(input: ChangePasswordRequest) {
      // All sessions (including this one) are revoked when the password changes,
      // so the client clears its active account and lets the user sign back in.
      await client.requestJson<null>(apiPath(API_PATHS.postAuthPassword), {
        method: 'POST',
        body: input,
      });
      clearLocalSession();
    },
    async accounts() {
      const response = await client.requestJson<AuthAccountsPayload>(apiPath(API_PATHS.getAuthAccounts), {
        auth: false,
      });
      setStoredAccountsSnapshot(response.activeUserUuid, response.accounts);
      return response;
    },
    async switchAccount(userUuid: string) {
      const response = await client.requestJson<SwitchAccountPayload>(apiPath(API_PATHS.postAuthAccountsSwitch), {
        method: 'POST',
        body: { userUuid },
      });
      setActiveUserUuid(response.user.uuid);
      return response;
    },
    async logout() {
      const response = await client.requestJson<LogoutPayload>(apiPath(API_PATHS.postAuthLogout), { method: 'POST' });
      clearLocalSession();
      setActiveUserUuid(response.switchedToUserUuid);
      return response;
    },
    async logoutAll() {
      const response = await client.requestJson<LogoutPayload>(apiPath(API_PATHS.postAuthLogoutAll), { method: 'POST' });
      clearLocalSession();
      setActiveUserUuid(response.switchedToUserUuid);
      return response;
    },
    async logoutOthers() {
      await client.requestJson<null>(apiPath(API_PATHS.postAuthLogoutOthers), { method: 'POST' });
    },
  };
}
