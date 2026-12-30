import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconFingerprint,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import logo from '../../assets/logo.svg';
import './AuthPage.css';
import { Checkbox, CodeInput, ControlDisabledNotice, Input, Modal, UsernameDisplay } from '../../components/common';
import { useSystemFlags } from '../../lib/hooks/useFeatureFlags';
import { getActiveUserUuid, getStoredAccounts, removeStoredAccount, type StoredAccount } from '../../lib/accounts';
import { getSafeRedirect, stripInviteParam, withInviteParam } from '../../lib/redirects';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/api/client';
import {
  PASSWORD_RULES,
  getPasswordValidationChecks,
  getPasswordValidationErrors,
  type PasswordValidationChecks,
} from '@common/utils/password';
import { getUsernameValidationError } from '@common/utils/username';
import { getEmailValidationError } from '@common/utils/email';
import { EMAIL_CODE_LENGTH, type AuthSession } from '@common';
import {
  browserSupportsPasskeys,
  registerPasskey,
  shouldOfferPasskeyPrompt,
  signInWithPasskey,
} from '../../lib/passkeys';

type AuthMode = 'login' | 'signup';
type LoginStage = 'identifier' | 'password' | 'device-code' | 'passkey-prompt' | 'forgot' | 'forgot-code';
type SignupStage = 'email' | 'password' | 'email-code' | 'passkey-prompt' | 'done';

const shouldAutoFocus = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: fine)').matches);

interface FormData {
  username: string;
  password: string;
  confirmPassword: string;
  email: string;
}

interface AuthErrorState {
  message: string;
  retryUntil: number | null;
}

const RESEND_COOLDOWN_SECONDS = 30;

function formatAuthError(error: unknown, fallback: string): { error: AuthErrorState; now: number } {
  const now = Date.now();
  if (error instanceof ApiError && error.status === 429) {
    const seconds = Math.max(1, Math.ceil(error.retryAfterSeconds ?? 1));
    return { error: { message: 'Too many requests.', retryUntil: now + seconds * 1000 }, now };
  }
  return {
    error: { message: error instanceof Error ? error.message : fallback, retryUntil: null },
    now,
  };
}

function createCodeExpiry(value: Date | string | number | null | undefined) {
  const now = Date.now();
  const date = value === null || value === undefined ? null : value instanceof Date ? value : new Date(value);
  return { expiresAt: date && !Number.isNaN(date.getTime()) ? date : null, now };
}

function getPasswordStrength(password: string, checks: PasswordValidationChecks) {
  const metCount = PASSWORD_RULES.filter((rule) => checks[rule.key]).length;
  const bonus = password.length >= 14 ? 1 : 0;
  const score = password.length === 0 ? 0 : Math.min(4, Math.max(1, Math.round(((metCount + bonus) / (PASSWORD_RULES.length + 1)) * 4)));
  const labels = ['', 'Weak', 'Fair', 'Good', 'Strong'];
  const tones = ['', 'weak', 'fair', 'good', 'strong'];
  return { score, label: labels[score], tone: tones[score] };
}

function PasswordStrengthMeter({ password, checks }: Readonly<{ password: string; checks: PasswordValidationChecks }>) {
  const { score, label, tone } = getPasswordStrength(password, checks);
  const missing = PASSWORD_RULES.filter((rule) => !checks[rule.key]);

  return (
    <div className="auth-strength" aria-live="polite">
      <div className="auth-strength__header">
        <span>Password strength</span>
        <span className={`auth-strength__label is-${tone}`}>{password ? label : 'Enter a password'}</span>
      </div>
      <div className="auth-strength__bars" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={`auth-strength__bar ${score >= segment ? `is-filled is-${tone}` : ''}`}
          />
        ))}
      </div>
      {password.length > 0 && missing.length > 0 && (
        <ul className="auth-strength__missing">
          {missing.map((rule) => (
            <li key={rule.key}>
              <IconX size={13} strokeWidth={2} aria-hidden="true" />
              <span>{rule.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StageDots({ total, current }: Readonly<{ total: number; current: number }>) {
  return (
    <div className="auth-steps" aria-label={`Step ${current + 1} of ${total}`}>
      {Array.from({ length: total }).map((_, idx) => (
        <span
          key={idx}
          className={`auth-steps__dot ${idx < current ? 'is-done' : idx === current ? 'is-active' : ''}`}
        />
      ))}
    </div>
  );
}

export interface AuthPageProps {
  initialMode?: AuthMode;
}

export const AuthPage = ({ initialMode }: AuthPageProps = {}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');
  const requestedRedirect = getSafeRedirect(searchParams.get('redirect'));
  const redirectTo = inviteToken ? withInviteParam(requestedRedirect, inviteToken) : requestedRedirect;
  const signupRedirect = stripInviteParam(redirectTo);
  const mode: AuthMode = initialMode ?? (location.pathname.includes('register') ? 'signup' : 'login');

  const [loginStage, setLoginStage] = useState<LoginStage>('identifier');
  const [signupStage, setSignupStage] = useState<SignupStage>('email');

  const [formData, setFormData] = useState<FormData>({
    username: '',
    password: '',
    confirmPassword: '',
    email: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Partial<FormData>>({});
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);
  const [passkeyAdded, setPasskeyAdded] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<AuthErrorState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [storedAccounts, setStoredAccounts] = useState<StoredAccount[]>(() => getStoredAccounts());
  const [accountToRemove, setAccountToRemove] = useState<StoredAccount | null>(null);
  const [codeExpiresAt, setCodeExpiresAt] = useState<Date | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  const activeUserUuid = getActiveUserUuid();
  const { flags: systemFlags } = useSystemFlags();
  const signUpsEnabled = systemFlags['auth.signUpsEnabled'] !== false;
  const serviceSuspended = Boolean(systemFlags['service.suspended']);
  const maintenanceBanner = typeof systemFlags['service.maintenanceBanner'] === 'string' ? systemFlags['service.maintenanceBanner'].trim() : '';
  const passkeysFlagEnabled = systemFlags['auth.passkeysEnabled'] !== false;
  const passwordLoginEnabled = systemFlags['auth.passwordLoginEnabled'] !== false;
  const supportsPasskeys = useMemo(() => browserSupportsPasskeys() && passkeysFlagEnabled, [passkeysFlagEnabled]);

  useEffect(() => {
    const refresh = () => setStoredAccounts(getStoredAccounts());
    void api.auth.accounts().then(() => refresh()).catch(() => {});
    window.addEventListener('ayphr-accounts-changed', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('ayphr-accounts-changed', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('ayphr-accounts-changed', refresh);
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    const retryUntil = authError?.retryUntil ?? null;
    if (!codeExpiresAt && !retryUntil) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [codeExpiresAt, authError?.retryUntil]);



  const rateLimitRemaining = authError?.retryUntil
    ? Math.max(0, Math.ceil((authError.retryUntil - now) / 1000))
    : 0;
  const isRateLimited = rateLimitRemaining > 0;
  const visibleError = authError
    ? authError.retryUntil
      ? isRateLimited
        ? `Too many requests. Try again in ${rateLimitRemaining}s.`
        : 'Too many requests. You can try again now.'
      : authError.message
    : null;
  const codeSecondsRemaining = codeExpiresAt
    ? Math.max(0, Math.ceil((codeExpiresAt.getTime() - now) / 1000))
    : null;

  const applyAuthError = (error: unknown, fallback: string) => {
    const formatted = formatAuthError(error, fallback);
    setNow(formatted.now);
    setAuthError(formatted.error);
  };

  const setCodeExpiry = (value: Date | string | number | null | undefined) => {
    const expiry = createCodeExpiry(value);
    setNow(expiry.now);
    setCodeExpiresAt(expiry.expiresAt);
  };

  const updateField = (field: keyof FormData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    if (authError) setAuthError(null);
  };

  const handleChooseAccount = async (userUuid: string) => {
    try {
      await api.auth.switchAccount(userUuid);
      api.users.invalidateMe();
      await api.users.me();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        removeStoredAccount(userUuid);
        setStoredAccounts(getStoredAccounts());
        return;
      }
    }
    navigate(redirectTo);
  };

  const handleRemoveAccount = async () => {
    if (!accountToRemove) return;
    const targetUuid = accountToRemove.user.uuid;
    const wasActive = targetUuid === activeUserUuid;
    try {
      await api.auth.switchAccount(targetUuid);
      await api.auth.logout();
    } catch {
      removeStoredAccount(targetUuid);
    }
    if (wasActive) api.users.invalidateMe();
    setStoredAccounts(getStoredAccounts());
    setAccountToRemove(null);
  };

  const handlePasskeySignIn = async () => {
    setAuthError(null);
    setIsPasskeyLoading(true);
    try {
      await signInWithPasskey(formData.username.trim() || undefined);
      navigate(redirectTo);
    } catch (error) {
      applyAuthError(error, 'Passkey sign-in failed. Please try again.');
    } finally {
      setIsPasskeyLoading(false);
    }
  };

  const handleSetupPasskey = async (nextAfterSetup: () => void) => {
    setPasskeyError(null);
    setIsPasskeyLoading(true);
    try {
      await registerPasskey(formData.password);
      setPasskeyAdded(true);
      nextAfterSetup();
    } catch (error) {
      setPasskeyError(error instanceof Error ? error.message : 'Could not set up a passkey.');
    } finally {
      setIsPasskeyLoading(false);
    }
  };

  type PasswordLoginResult = Awaited<ReturnType<typeof api.auth.login>> | AuthSession;

  const handleLoginResult = (result: PasswordLoginResult) => {
    if ('requiresDeviceVerification' in result && result.requiresDeviceVerification) {
      setCode('');
      setCodeExpiry(result.expiresAt);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setLoginStage('device-code');
      return;
    }
    const hasPasskeys = 'hasPasskeys' in result ? result.hasPasskeys : undefined;
    if (shouldOfferPasskeyPrompt(hasPasskeys, supportsPasskeys)) {
      setPasskeyError(null);
      setLoginStage('passkey-prompt');
      return;
    }
    navigate(redirectTo);
  };

  const renderCodeExpiry = () => {
    if (codeSecondsRemaining === null) {
      return <p className="auth-stage__meta">Check your email for the code.</p>;
    }
    if (codeSecondsRemaining === 0) {
      return <p className="auth-stage__meta is-warn" role="status">Code expired — request a new one</p>;
    }
    return (
      <p className="auth-stage__meta" role="timer">
        Expires in {Math.floor(codeSecondsRemaining / 60)}:{String(codeSecondsRemaining % 60).padStart(2, '0')}
      </p>
    );
  };

  const switchMode = (next: AuthMode) => {
    setAuthError(null);
    setNotice(null);
    setFieldErrors({});
    setCode('');
    setCodeExpiresAt(null);
    setPasskeyAdded(false);
    setPasskeyError(null);
    void navigate(`${next === 'signup' ? '/auth/register' : '/auth/login'}${location.search}`);
  };

  // --- LOGIN HANDLERS ---
  const handleLoginIdentifierNext = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = formData.username.trim();
    if (!trimmed) {
      setFieldErrors({ username: 'Enter your username or email' });
      return;
    }
    setAuthError(null);
    setLoginStage('password');
  };

  const handleLoginPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.password) {
      setFieldErrors({ password: 'Enter your password' });
      return;
    }
    setIsLoading(true);
    setAuthError(null);
    try {
      const result = await api.auth.login({
        username: formData.username.trim(),
        password: formData.password,
      });
      handleLoginResult(result);
    } catch (error) {
      applyAuthError(error, 'Sign in failed. Check your credentials and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoginVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== EMAIL_CODE_LENGTH) {
      setAuthError({ message: `Enter the ${EMAIL_CODE_LENGTH}-digit code sent to your email`, retryUntil: null });
      return;
    }
    setIsLoading(true);
    setAuthError(null);
    try {
      const session = await api.auth.verifyDeviceLogin({
        username: formData.username.trim(),
        code,
      });
      handleLoginResult(session);
    } catch (error) {
      applyAuthError(error, 'Invalid verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) {
      setAuthError({ message: 'Enter your email or username', retryUntil: null });
      return;
    }
    setIsLoading(true);
    setAuthError(null);
    try {
      const result = await api.auth.forgotPassword({ identifier: identifier.trim() });
      setCode('');
      setCodeExpiry(result.expiresAt);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setLoginStage('forgot-code');
    } catch (error) {
      applyAuthError(error, 'Failed to send reset code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== EMAIL_CODE_LENGTH) {
      setAuthError({ message: `Enter the ${EMAIL_CODE_LENGTH}-digit code`, retryUntil: null });
      return;
    }
    const errs = getPasswordValidationErrors(resetPassword);
    if (errs.length > 0) {
      setAuthError({ message: errs[0], retryUntil: null });
      return;
    }
    if (resetPassword !== resetConfirmPassword) {
      setAuthError({ message: 'Passwords do not match', retryUntil: null });
      return;
    }
    setIsLoading(true);
    setAuthError(null);
    try {
      await api.auth.resetPassword({
        identifier: identifier.trim(),
        code,
        newPassword: resetPassword,
      });
      setLoginStage('identifier');
      setResetPassword('');
      setResetConfirmPassword('');
      setCode('');
      setNotice('Your password has been reset. Sign in with your new password.');
    } catch (error) {
      applyAuthError(error, 'Failed to reset password.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendDeviceCode = async () => {
    if (resendCooldown > 0 || isLoading || isRateLimited) return;
    setIsLoading(true);
    setAuthError(null);
    try {
      const result = await api.auth.login({
        username: formData.username.trim(),
        password: formData.password,
      });
      handleLoginResult(result);
    } catch (error) {
      applyAuthError(error, 'Failed to resend code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendEmailCode = async (target: 'signup' | 'forgot') => {
    if (resendCooldown > 0 || isLoading || isRateLimited) return;
    setIsLoading(true);
    setAuthError(null);
    try {
      const result = target === 'signup'
        ? await api.auth.requestEmailCode({ email: formData.email.trim() })
        : await api.auth.forgotPassword({ identifier: identifier.trim() });
      setCodeExpiry(result.expiresAt);
      setCode('');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      applyAuthError(error, 'Failed to resend code.');
    } finally {
      setIsLoading(false);
    }
  };

  // --- SIGNUP HANDLERS ---
  const handleSignupEmailNext = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Partial<FormData> = {};
    const emailErr = !formData.email.trim()
      ? 'Email is required'
      : getEmailValidationError(formData.email.trim());
    const userErr = !formData.username.trim()
      ? 'Username is required'
      : getUsernameValidationError(formData.username.trim());
    if (emailErr) errs.email = emailErr;
    if (userErr) errs.username = userErr;
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setAuthError(null);
    setSignupStage('password');
  };

  const handleSignupPasswordNext = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Partial<FormData> = {};
    const pwErr = !formData.password ? 'Password is required' : getPasswordValidationErrors(formData.password)[0];
    if (pwErr) errs.password = pwErr;
    if (!formData.confirmPassword) errs.confirmPassword = 'Confirm your password';
    else if (formData.password !== formData.confirmPassword) errs.confirmPassword = 'Passwords do not match';
    if (!acceptedPolicies) setPolicyError('Accept the Terms of Service and Privacy Policy to continue');
    else setPolicyError(null);

    if (Object.keys(errs).length > 0 || !acceptedPolicies) {
      setFieldErrors(errs);
      return;
    }

    setIsLoading(true);
    setAuthError(null);
    try {
      const result = await api.auth.requestEmailCode({ email: formData.email.trim() });
      setCode('');
      setCodeExpiry(result.expiresAt);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setSignupStage('email-code');
    } catch (error) {
      applyAuthError(error, 'Could not send verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignupVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== EMAIL_CODE_LENGTH) {
      setAuthError({ message: `Enter the ${EMAIL_CODE_LENGTH}-digit code sent to your email`, retryUntil: null });
      return;
    }
    setIsLoading(true);
    setAuthError(null);
    try {
      await api.auth.register({
        username: formData.username.trim(),
        password: formData.password,
        email: formData.email.trim(),
        code,
        acceptPolicies: acceptedPolicies,
        ...(inviteToken ? { inviteToken } : {}),
      });
      // Register stores the active session token automatically — no re-login needed.
      if (supportsPasskeys) setSignupStage('passkey-prompt');
      else setSignupStage('done');
    } catch (error) {
      applyAuthError(error, 'Registration failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const passwordChecks = getPasswordValidationChecks(formData.password);
  const resetPasswordChecks = getPasswordValidationChecks(resetPassword);

  const signupStageIndex =
    signupStage === 'email' ? 0
      : signupStage === 'password' ? 1
        : signupStage === 'email-code' ? 1
          : signupStage === 'passkey-prompt' ? 2
            : 3;

  const loginStageIndex =
    loginStage === 'identifier' ? 0
      : loginStage === 'password' ? 1
        : loginStage === 'device-code' ? 2
          : 3;

  return (
    <div className="auth-shell">
      <div className="auth-shell__glow" aria-hidden="true" />

      <main className="auth-shell__main">
        <a className="auth-brand" href="/">
          <img src={logo} alt="Ayphr" width={24} height={24} className="auth-brand__logo" />
          <span>Ayphr</span>
        </a>

        <div className="auth-stage" key={`${mode}-${mode === 'signup' ? signupStage : loginStage}`}>
          {mode === 'signup' && <StageDots total={4} current={signupStageIndex} />}
          {mode === 'login' && (loginStage === 'identifier' || loginStage === 'password' || loginStage === 'device-code' || loginStage === 'passkey-prompt') && (
            <StageDots total={loginStage === 'passkey-prompt' ? 4 : loginStage === 'device-code' ? 3 : 2} current={loginStageIndex} />
          )}

          {maintenanceBanner && (
            <div className="auth-banner auth-banner--info sq-border" role="status">
              {maintenanceBanner}
            </div>
          )}

          {serviceSuspended && (
            <div className="auth-banner auth-banner--error sq-border" role="status">
              Service is temporarily suspended for maintenance. Only staff accounts can sign in right now.
            </div>
          )}

          {visibleError && (
            <div className="auth-banner auth-banner--error sq-border" role="alert">
              {visibleError}
            </div>
          )}

          {notice && (
            <div className="auth-banner auth-banner--success sq-border" role="status">
              {notice}
            </div>
          )}

          {/* ===================== SIGNUP STAGES ===================== */}
          {mode === 'signup' && !signUpsEnabled && (
            <ControlDisabledNotice
              title="Sign-ups are currently disabled"
              description="New account registration is temporarily paused. Please try again later or sign in to an existing account."
              actionLabel="Sign in instead"
              onAction={() => switchMode('login')}
            />
          )}

          {mode === 'signup' && signUpsEnabled && signupStage === 'email' && (
            <form onSubmit={handleSignupEmailNext} className="auth-form">
              <div className="auth-stage__heading">
                <h1>Create your account</h1>
                <p>Start with your email and choose a username.</p>
              </div>

              <Input
                label="Email"
                name="email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="you@domain.com"
                value={formData.email}
                onChange={(e) => updateField('email', e.target.value)}
                error={fieldErrors.email}
                autoFocus={shouldAutoFocus()}
                fullWidth
              />

              <Input
                label="Username"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Choose a username"
                value={formData.username}
                onChange={(e) => updateField('username', e.target.value)}
                error={fieldErrors.username}
                fullWidth
              />

              <button type="submit" className="auth-btn auth-btn--primary sq-btn">
                <span>Continue</span>
                <IconArrowRight size={16} strokeWidth={2} aria-hidden="true" />
              </button>

              <p className="auth-switch">
                Already have an account?{' '}
                <button type="button" onClick={() => switchMode('login')}>Sign in</button>
              </p>
            </form>
          )}

          {mode === 'signup' && signUpsEnabled && signupStage === 'password' && (
            <form onSubmit={handleSignupPasswordNext} className="auth-form">
              <button type="button" className="auth-back" onClick={() => setSignupStage('email')}>
                <IconArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>{formData.email}</span>
              </button>

              <div className="auth-stage__heading">
                <h1>Set a password</h1>
                <p>Use a strong password to keep your sensors secure.</p>
              </div>

              <Input
                label="Password"
                name="password"
                type="password"
                autoComplete="new-password"
                revealable
                placeholder="Create a password"
                value={formData.password}
                onChange={(e) => updateField('password', e.target.value)}
                error={fieldErrors.password}
                autoFocus={shouldAutoFocus()}
                fullWidth
              />

              <PasswordStrengthMeter password={formData.password} checks={passwordChecks} />

              <Input
                label="Confirm password"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                revealable
                placeholder="Re-enter your password"
                value={formData.confirmPassword}
                onChange={(e) => updateField('confirmPassword', e.target.value)}
                error={fieldErrors.confirmPassword}
                fullWidth
              />

              <Checkbox
                checked={acceptedPolicies}
                onChange={(e) => {
                  setAcceptedPolicies(e.target.checked);
                  if (policyError) setPolicyError(null);
                }}
                error={policyError ?? undefined}
                label={
                  <>
                    I agree to the{' '}
                    <a href="/policies/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a>
                    {' '}and{' '}
                    <a href="/policies/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
                  </>
                }
              />

              <button
                type="submit"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={isLoading || isRateLimited}
              >
                <span>{isLoading ? 'Sending code…' : 'Create account'}</span>
                {!isLoading && <IconArrowRight size={16} strokeWidth={2} aria-hidden="true" />}
              </button>
            </form>
          )}

          {mode === 'signup' && signUpsEnabled && signupStage === 'email-code' && (
            <form onSubmit={handleSignupVerifySubmit} className="auth-form">
              <button type="button" className="auth-back" onClick={() => setSignupStage('password')}>
                <IconArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>Back</span>
              </button>

              <div className="auth-stage__heading">
                <h1>Verify your email</h1>
                <p>Enter the {EMAIL_CODE_LENGTH}-digit code sent to <strong>{formData.email}</strong>.</p>
              </div>

              <CodeInput value={code} onChange={setCode} autoFocus={shouldAutoFocus()} />
              {renderCodeExpiry()}

              <button
                type="submit"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={isLoading || isRateLimited}
              >
                <span>{isLoading ? 'Verifying…' : 'Verify email'}</span>
              </button>

              <div className="auth-inline-actions">
                <button
                  type="button"
                  className="auth-btn auth-btn--ghost sq-border"
                  disabled={resendCooldown > 0 || isLoading || isRateLimited}
                  onClick={() => void handleResendEmailCode('signup')}
                >
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                </button>
                <button
                  type="button"
                  className="auth-btn auth-btn--ghost sq-border"
                  onClick={() => setSignupStage('email')}
                >
                  Change email
                </button>
              </div>
            </form>
          )}

          {mode === 'signup' && signUpsEnabled && signupStage === 'passkey-prompt' && (
            <div className="auth-form">
              <div className="auth-hero-icon sq-border" aria-hidden="true">
                <IconFingerprint size={28} strokeWidth={1.6} />
              </div>

              <div className="auth-stage__heading">
                <h1>Set up a passkey</h1>
                <p>Sign in faster next time using Touch ID, Face ID, or your security key.</p>
              </div>

              {passkeyError && (
                <div className="auth-banner auth-banner--error sq-border" role="alert">
                  {passkeyError}
                </div>
              )}

              <button
                type="button"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={isPasskeyLoading}
                onClick={() => void handleSetupPasskey(() => setSignupStage('done'))}
              >
                <IconFingerprint size={17} strokeWidth={1.9} aria-hidden="true" />
                <span>{isPasskeyLoading ? 'Setting up…' : 'Set up passkey'}</span>
              </button>

              <button
                type="button"
                className="auth-btn auth-btn--ghost sq-border"
                disabled={isPasskeyLoading}
                onClick={() => setSignupStage('done')}
              >
                Skip for now
              </button>
            </div>
          )}

          {mode === 'signup' && signupStage === 'done' && (
            <div className="auth-form">
              <div className="auth-hero-icon auth-hero-icon--success sq-border" aria-hidden="true">
                <IconCheck size={28} strokeWidth={2} />
              </div>

              <div className="auth-stage__heading">
                <h1>You’re all set up</h1>
                <p>
                  Welcome to Ayphr, <strong>{formData.username.trim()}</strong>.
                  {passkeyAdded ? ' Your passkey is active and you’re signed in.' : ' You’re signed in and ready to go.'}
                </p>
              </div>

              <button
                type="button"
                className="auth-btn auth-btn--primary sq-btn"
                onClick={() => navigate(signupRedirect)}
              >
                <span>Continue to dashboard</span>
                <IconArrowRight size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          )}

          {/* ===================== LOGIN STAGES ===================== */}
          {mode === 'login' && loginStage === 'identifier' && (
            <form onSubmit={handleLoginIdentifierNext} className="auth-form">
              <div className="auth-stage__heading">
                <h1>Sign in to Ayphr</h1>
                <p>Enter your username or email to continue.</p>
              </div>

              {storedAccounts.length > 0 && (
                <div className="auth-accounts">
                  {storedAccounts.map((account) => (
                    <div key={account.user.uuid} className="auth-accounts__row sq-border">
                      <button
                        type="button"
                        className="auth-accounts__pick"
                        onClick={() => void handleChooseAccount(account.user.uuid)}
                      >
                        <UsernameDisplay
                          username={account.user.username}
                          badges={account.user.badges}
                          country={account.user.country}
                          avatarUrl={account.user.avatarUrl}
                          avatarSize={26}
                        />
                      </button>
                      <button
                        type="button"
                        className="auth-accounts__remove"
                        aria-label={`Remove ${account.user.username}`}
                        onClick={() => setAccountToRemove(account)}
                      >
                        <IconTrash size={15} strokeWidth={1.7} />
                      </button>
                    </div>
                  ))}
                  <div className="auth-divider"><span>or continue with</span></div>
                </div>
              )}

              <Input
                label="Username or email"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="you@domain.com"
                value={formData.username}
                onChange={(e) => updateField('username', e.target.value)}
                error={fieldErrors.username}
                autoFocus={shouldAutoFocus()}
                fullWidth
              />

              <button type="submit" className="auth-btn auth-btn--primary sq-btn">
                <span>Continue</span>
                <IconArrowRight size={16} strokeWidth={2} aria-hidden="true" />
              </button>

              {supportsPasskeys && (
                <>
                  <div className="auth-divider"><span>or</span></div>
                  <button
                    type="button"
                    className="auth-btn auth-btn--secondary sq-border"
                    disabled={isPasskeyLoading || isRateLimited}
                    onClick={() => void handlePasskeySignIn()}
                  >
                    <IconFingerprint size={17} strokeWidth={1.8} aria-hidden="true" />
                    <span>{isPasskeyLoading ? 'Waiting for passkey…' : 'Sign in with a passkey'}</span>
                  </button>
                </>
              )}

              <p className="auth-switch">
                New to Ayphr?{' '}
                <button type="button" onClick={() => switchMode('signup')}>Create an account</button>
              </p>
            </form>
          )}

          {mode === 'login' && loginStage === 'password' && (
            <form onSubmit={handleLoginPasswordSubmit} className="auth-form">
              <button type="button" className="auth-back" onClick={() => setLoginStage('identifier')}>
                <IconArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>{formData.username}</span>
              </button>

              <div className="auth-stage__heading">
                <h1>Enter your password</h1>
                <p>Verify it’s you to open your dashboard.</p>
              </div>

              {passwordLoginEnabled ? (
                <Input
                  label="Password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  revealable
                  placeholder="Enter your password"
                  value={formData.password}
                  onChange={(e) => updateField('password', e.target.value)}
                  error={fieldErrors.password}
                  autoFocus={shouldAutoFocus()}
                  fullWidth
                />
              ) : (
                <div className="auth-banner auth-banner--error sq-border" role="status">
                  Password sign-in is temporarily disabled. Please sign in with a passkey.
                </div>
              )}

              <div className="auth-aux-row">
                <button
                  type="button"
                  className="auth-link"
                  onClick={() => {
                    setIdentifier(formData.username);
                    setAuthError(null);
                    setLoginStage('forgot');
                  }}
                >
                  Forgot password?
                </button>
              </div>

              {passwordLoginEnabled && (
                <button
                  type="submit"
                  className="auth-btn auth-btn--primary sq-btn"
                  disabled={isLoading || isRateLimited}
                >
                  <span>{isLoading ? 'Signing in…' : 'Sign in'}</span>
                  {!isLoading && <IconArrowRight size={16} strokeWidth={2} aria-hidden="true" />}
                </button>
              )}

              {supportsPasskeys && (
                <button
                  type="button"
                  className="auth-btn auth-btn--secondary sq-border"
                  disabled={isPasskeyLoading || isLoading || isRateLimited}
                  onClick={() => void handlePasskeySignIn()}
                >
                  <IconFingerprint size={17} strokeWidth={1.8} aria-hidden="true" />
                  <span>{isPasskeyLoading ? 'Waiting for passkey…' : 'Use a passkey instead'}</span>
                </button>
              )}
            </form>
          )}

          {mode === 'login' && loginStage === 'device-code' && (
            <form onSubmit={handleLoginVerifySubmit} className="auth-form">
              <button type="button" className="auth-back" onClick={() => setLoginStage('password')}>
                <IconArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>Back</span>
              </button>

              <div className="auth-stage__heading">
                <h1>Verify your login</h1>
                <p>We noticed a sign-in from a new device. Enter the {EMAIL_CODE_LENGTH}-digit code sent to your email.</p>
              </div>

              <CodeInput value={code} onChange={setCode} autoFocus={shouldAutoFocus()} />
              {renderCodeExpiry()}

              <button
                type="submit"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={isLoading || isRateLimited}
              >
                <span>{isLoading ? 'Verifying…' : 'Verify & sign in'}</span>
              </button>

              <div className="auth-inline-actions">
                <button
                  type="button"
                  className="auth-btn auth-btn--ghost sq-border"
                  disabled={resendCooldown > 0 || isLoading || isRateLimited}
                  onClick={() => void handleResendDeviceCode()}
                >
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                </button>
                <button
                  type="button"
                  className="auth-btn auth-btn--ghost sq-border"
                  onClick={() => setLoginStage('identifier')}
                >
                  Use another account
                </button>
              </div>
            </form>
          )}

          {mode === 'login' && loginStage === 'passkey-prompt' && (
            <div className="auth-form">
              <div className="auth-hero-icon sq-border" aria-hidden="true">
                <IconFingerprint size={28} strokeWidth={1.6} />
              </div>

              <div className="auth-stage__heading">
                <h1>Set up a passkey?</h1>
                <p>Skip your password next time with biometric sign-in or a hardware key.</p>
              </div>

              {passkeyError && (
                <div className="auth-banner auth-banner--error sq-border" role="alert">
                  {passkeyError}
                </div>
              )}

              <button
                type="button"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={isPasskeyLoading}
                onClick={() => void handleSetupPasskey(() => navigate(redirectTo))}
              >
                <IconFingerprint size={17} strokeWidth={1.9} aria-hidden="true" />
                <span>{isPasskeyLoading ? 'Setting up…' : 'Set up passkey'}</span>
              </button>

              <button
                type="button"
                className="auth-btn auth-btn--ghost sq-border"
                disabled={isPasskeyLoading}
                onClick={() => navigate(redirectTo)}
              >
                Continue to dashboard
              </button>
            </div>
          )}

          {mode === 'login' && loginStage === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="auth-form">
              <button type="button" className="auth-back" onClick={() => setLoginStage('identifier')}>
                <IconArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>Back to sign in</span>
              </button>

              <div className="auth-stage__heading">
                <h1>Reset password</h1>
                <p>We’ll send a {EMAIL_CODE_LENGTH}-digit code to the email on your account.</p>
              </div>

              <Input
                label="Username or email"
                name="identifier"
                type="text"
                autoComplete="username"
                placeholder="you@domain.com"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoFocus={shouldAutoFocus()}
                fullWidth
              />

              <button
                type="submit"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={isLoading || isRateLimited}
              >
                <span>{isLoading ? 'Sending…' : 'Send reset code'}</span>
              </button>
            </form>
          )}

          {mode === 'login' && loginStage === 'forgot-code' && (
            <form onSubmit={handleForgotCodeSubmit} className="auth-form">
              <button type="button" className="auth-back" onClick={() => setLoginStage('forgot')}>
                <IconArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>Back</span>
              </button>

              <div className="auth-stage__heading">
                <h1>Choose a new password</h1>
                <p>Enter the code sent for <strong>{identifier}</strong> and set a new password.</p>
              </div>

              <CodeInput value={code} onChange={setCode} autoFocus={shouldAutoFocus()} />
              {renderCodeExpiry()}

              <Input
                label="New password"
                name="resetPassword"
                type="password"
                autoComplete="new-password"
                revealable
                placeholder="Create a new password"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                fullWidth
              />

              <PasswordStrengthMeter password={resetPassword} checks={resetPasswordChecks} />

              <Input
                label="Confirm new password"
                name="resetConfirmPassword"
                type="password"
                autoComplete="new-password"
                revealable
                placeholder="Re-enter your new password"
                value={resetConfirmPassword}
                onChange={(e) => setResetConfirmPassword(e.target.value)}
                fullWidth
              />

              <button
                type="submit"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={isLoading || isRateLimited}
              >
                <span>{isLoading ? 'Resetting…' : 'Reset password'}</span>
              </button>

              <button
                type="button"
                className="auth-btn auth-btn--ghost sq-border"
                disabled={resendCooldown > 0 || isLoading || isRateLimited}
                onClick={() => void handleResendEmailCode('forgot')}
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
              </button>
            </form>
          )}
        </div>

        <footer className="auth-shell__footer">
          <a href="/policies/terms">Terms</a>
          <span aria-hidden="true">·</span>
          <a href="/policies/privacy">Privacy</a>
          <span aria-hidden="true">·</span>
          <span>&copy; {new Date().getFullYear()} Ayphr</span>
        </footer>
      </main>

      <Modal
        isOpen={accountToRemove !== null}
        onClose={() => setAccountToRemove(null)}
        onConfirm={handleRemoveAccount}
        title="Remove account from this device?"
        confirmText="Remove"
        isDangerous
      >
        <p>
          Remove {accountToRemove?.user.username ?? 'this account'} from this device? You can sign in
          again anytime.
        </p>
      </Modal>
    </div>
  );
};
