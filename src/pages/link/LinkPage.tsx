import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IconAlertCircle, IconArrowRight, IconCheck, IconDeviceDesktop } from '@tabler/icons-react';
import { api } from '../../lib/api';
import { Select, UsernameDisplay } from '../../components/common';
import { getActiveToken, getStoredAccounts, isStoredAccountExpired, setActiveToken, type StoredAccount } from '../../lib/accounts';
import { PAIRING_CODE_LENGTH, type Location } from '@common';
import logo from '../../assets/logo.svg';
import '../auth/AuthPage.css';
import './LinkPage.css';

export const LinkPage = () => {
  const navigate = useNavigate();
  const [storedAccounts, setStoredAccounts] = useState<StoredAccount[]>(() => getStoredAccounts());
  const [activeTokenState, setActiveTokenState] = useState<string | null>(() => getActiveToken());
  useEffect(() => {
    const refresh = () => {
      setStoredAccounts(getStoredAccounts());
      setActiveTokenState(getActiveToken());
    };
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [code, setCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ linked: boolean } | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState('');

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    void (async () => {
      try {
        const loaded = await api.locations.listMine();
        if (!active) return;
        setLocations(loaded);
        if (loaded.length > 0) setSelectedLocationId(loaded[0].id);
      } catch {
        // Ignore; linking can still proceed with the default location.
      }
    })();
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    let active = true;
    const check = async () => {
      setIsCheckingAuth(true);
      try {
        const { user } = await api.auth.me();
        if (active) {
          if (!user.email) {
            navigate('/dashboard', { replace: true });
            return;
          }
          setIsAuthenticated(true);
          setIsCheckingAuth(false);
        }
      } catch {
        if (!active) return;
        setIsAuthenticated(false);
        setIsCheckingAuth(false);
        const hasEligibleAccount = getStoredAccounts().some((account) => !isStoredAccountExpired(account));
        if (!hasEligibleAccount) {
          navigate(`/auth/login?redirect=${encodeURIComponent('/link')}`, { replace: true });
        }
      }
    };
    void check();
    return () => {
      active = false;
    };
  }, [navigate, activeTokenState]);

  useEffect(() => {
    if (!isCheckingAuth && !isAuthenticated) {
      const hasEligibleAccount = storedAccounts.some((account) => !isStoredAccountExpired(account));
      if (!hasEligibleAccount) {
        navigate(`/auth/login?redirect=${encodeURIComponent('/link')}`, { replace: true });
      }
    }
  }, [isCheckingAuth, isAuthenticated, storedAccounts, navigate]);

  const handleChooseAccount = (token: string) => {
    setActiveToken(token);
    setActiveTokenState(token);
    setStoredAccounts(getStoredAccounts());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = code.trim().toUpperCase();
    if (trimmed.length !== PAIRING_CODE_LENGTH) {
      setError(`Enter the ${PAIRING_CODE_LENGTH}-character code from your device.`);
      return;
    }

    setIsLoading(true);
    try {
      await api.devices.linkByCode(trimmed, selectedLocationId || undefined);
      setResult({ linked: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to link device');
    } finally {
      setIsLoading(false);
    }
  };

  const inputRefs = useRef<HTMLInputElement[]>([]);
  const lastEmittedCode = useRef(code);
  const [codeSlots, setCodeSlots] = useState<string[]>(() => (
    Array.from({ length: PAIRING_CODE_LENGTH }, (_, index) => code[index] ?? '')
  ));
  const eligibleAccounts = storedAccounts.filter((account) => !isStoredAccountExpired(account));
  const visibleAccounts = eligibleAccounts.filter((account) => account.token !== activeTokenState);
  const accountsToShow = visibleAccounts.length > 0 ? visibleAccounts : eligibleAccounts;

  useEffect(() => {
    if (code === lastEmittedCode.current) return;
    lastEmittedCode.current = code;
    setCodeSlots(Array.from({ length: PAIRING_CODE_LENGTH }, (_, index) => code[index] ?? ''));
  }, [code]);

  const commitCode = (next: string[]) => {
    const compact = next.join('');
    lastEmittedCode.current = compact;
    setCodeSlots(next);
    setCode(compact);
  };

  const setCodeAt = (index: number, char: string) => {
    const next = codeSlots.slice();
    next[index] = char ? char.toUpperCase().slice(0, 1) : '';
    commitCode(next);
  };

  const applyPaste = (startIndex: number, text: string) => {
    const cleaned = text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, PAIRING_CODE_LENGTH);
    if (!cleaned) return;
    const next = codeSlots.slice();
    for (let i = 0; i < cleaned.length; i += 1) {
      const index = startIndex + i;
      if (index < PAIRING_CODE_LENGTH) next[index] = cleaned[i];
    }
    commitCode(next);
    const nextFocus = Math.min(startIndex + cleaned.length, PAIRING_CODE_LENGTH - 1);
    inputRefs.current[nextFocus]?.focus();
  };

  const handleChange = (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (val.length > 1) {
      applyPaste(index, val);
      return;
    }
    setCodeAt(index, val);
    if (val && index < PAIRING_CODE_LENGTH - 1) inputRefs.current[index + 1]?.focus();
  };

  const handlePaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    applyPaste(index, e.clipboardData.getData('text'));
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (codeSlots[index]) {
        setCodeAt(index, '');
      } else if (index > 0) {
        setCodeAt(index - 1, '');
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'Delete') {
      e.preventDefault();
      setCodeAt(index, '');
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < PAIRING_CODE_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-shell__glow" aria-hidden="true" />
      <main className="auth-shell__main">
        <Link to="/" className="auth-brand">
          <img src={logo} alt="Ayphr" className="auth-brand__logo" />
          <span>Ayphr</span>
        </Link>

        {isCheckingAuth ? (
          <div className="auth-stage">
            <div className="auth-stage__heading">
              <h1>Link a device</h1>
              <p>Checking your session…</p>
            </div>
          </div>
        ) : !isAuthenticated ? (
          <div className="auth-stage">
            <div className="auth-hero-icon sq-border" aria-hidden="true">
              <IconDeviceDesktop size={24} strokeWidth={1.6} />
            </div>
            <div className="auth-stage__heading">
              <h1>Link a device</h1>
              <p>Choose an account to pair this device with.</p>
            </div>
            {eligibleAccounts.length > 0 ? (
              <>
                <div className="auth-accounts">
                  {accountsToShow.map((account) => (
                    <div key={account.user.uuid} className="auth-accounts__row sq-border">
                      <button
                        type="button"
                        className="auth-accounts__pick"
                        onClick={() => handleChooseAccount(account.token)}
                      >
                        <UsernameDisplay
                          username={account.user.username}
                          badges={account.user.badges}
                          country={account.user.country}
                          avatarUrl={account.user.avatarUrl}
                          avatarSize={28}
                        />
                      </button>
                      <IconArrowRight size={15} className="link-page__row-arrow" aria-hidden="true" />
                    </div>
                  ))}
                </div>
                <div className="auth-divider">or</div>
                <button
                  type="button"
                  className="auth-btn auth-btn--secondary sq-border"
                  onClick={() => navigate(`/auth/login?redirect=${encodeURIComponent('/link')}`)}
                >
                  Sign in with another account
                </button>
              </>
            ) : (
              <p className="auth-stage__meta">Redirecting to sign in…</p>
            )}
          </div>
        ) : result ? (
          <div className="auth-stage">
            <div className="auth-hero-icon auth-hero-icon--success sq-border" aria-hidden="true">
              <IconCheck size={24} strokeWidth={2} />
            </div>
            <div className="auth-stage__heading">
              <h1>Device linked</h1>
              <p>Your device is connected. On your device, select <strong>I linked it</strong> to receive the upload token.</p>
            </div>
            <button
              type="button"
              className="auth-btn auth-btn--primary sq-surface"
              onClick={() => navigate('/dashboard/devices')}
            >
              Go to devices
              <IconArrowRight size={16} strokeWidth={1.8} />
            </button>
          </div>
        ) : (
          <div className="auth-stage">
            <div className="auth-hero-icon sq-border" aria-hidden="true">
              <IconDeviceDesktop size={24} strokeWidth={1.6} />
            </div>
            <div className="auth-stage__heading">
              <h1>Link a device</h1>
              <p>Enter the {PAIRING_CODE_LENGTH}-character code displayed on your sensor to connect it to your account.</p>
            </div>

            {error && (
              <div className="auth-banner auth-banner--error sq-border link-page__error" role="alert">
                <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.75} />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="auth-form">
              {locations.length > 0 && (
                <Select
                  label="Location"
                  value={selectedLocationId}
                  onChange={(event) => setSelectedLocationId(event.target.value)}
                  options={locations.map((location) => ({
                    value: location.id,
                    label: location.name,
                  }))}
                  fullWidth
                />
              )}

              <div className="link-page__code-group">
                <span className="link-page__code-label">Pairing code</span>
                <div className="link-page__code" role="group" aria-label="Device pairing code">
                  {Array.from({ length: PAIRING_CODE_LENGTH }).map((_, i) => (
                    <div
                      key={i}
                      className={`link-page__slot sq-border${codeSlots[i] ? ' is-filled' : ''}`}
                    >
                      <input
                        ref={(el) => {
                          if (el) inputRefs.current[i] = el;
                        }}
                        className="link-page__code-input"
                        type="text"
                        inputMode="text"
                        autoCapitalize="characters"
                        autoComplete="one-time-code"
                        maxLength={1}
                        value={codeSlots[i] || ''}
                        onChange={(e) => handleChange(i, e)}
                        onPaste={(e) => handlePaste(i, e)}
                        onKeyDown={(e) => handleKeyDown(i, e)}
                        aria-label={`Character ${i + 1}`}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                className="auth-btn auth-btn--primary sq-surface"
                disabled={isLoading || code.trim().length !== PAIRING_CODE_LENGTH}
              >
                {isLoading ? 'Linking…' : 'Link device'}
                {!isLoading && <IconArrowRight size={16} strokeWidth={1.8} />}
              </button>
            </form>

            {eligibleAccounts.length > 1 && (
              <div className="link-page__accounts">
                <div className="auth-divider">or switch account</div>
                <div className="auth-accounts">
                  {accountsToShow.map((account) => (
                    <div key={account.user.uuid} className="auth-accounts__row sq-border">
                      <button
                        type="button"
                        className="auth-accounts__pick"
                        onClick={() => handleChooseAccount(account.token)}
                      >
                        <UsernameDisplay
                          username={account.user.username}
                          badges={account.user.badges}
                          country={account.user.country}
                          avatarUrl={account.user.avatarUrl}
                          avatarSize={24}
                        />
                      </button>
                      <IconArrowRight size={14} className="link-page__row-arrow" aria-hidden="true" />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <footer className="auth-shell__footer">
          <Link to="/dashboard">Dashboard</Link>
          <span aria-hidden="true">·</span>
          <Link to="/policies">Policies</Link>
        </footer>
      </main>
    </div>
  );
};
