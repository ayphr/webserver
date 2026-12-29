import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IconAlertCircle, IconArrowLeft, IconArrowRight } from '@tabler/icons-react';
import { api } from '../../lib/api';
import { Select, UsernameDisplay } from '../../components/common';
import { getActiveUserUuid, getStoredAccounts, isStoredAccountExpired, type StoredAccount } from '../../lib/accounts';
import { PAIRING_CODE_LENGTH, type Location } from '@common';
import logo from '../../assets/logo.svg';
import '../auth/AuthPage.css';
import './LinkPage.css';

type LinkStage = 'code' | 'details' | 'done';

export const LinkPage = () => {
  const navigate = useNavigate();
  const [storedAccounts, setStoredAccounts] = useState<StoredAccount[]>(() => getStoredAccounts());
  const [activeUserUuidState, setActiveUserUuidState] = useState<string | null>(() => getActiveUserUuid());
  useEffect(() => {
    const refresh = () => {
      setStoredAccounts(getStoredAccounts());
      setActiveUserUuidState(getActiveUserUuid());
    };
    void api.auth.accounts().then(() => refresh()).catch(() => {});
    window.addEventListener('ayphr-accounts-changed', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('ayphr-accounts-changed', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUsername, setCurrentUsername] = useState('');
  const [stage, setStage] = useState<LinkStage>('code');
  const [code, setCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
          setCurrentUsername(user.username);
          setIsAuthenticated(true);
          setIsCheckingAuth(false);
        }
      } catch {
        if (!active) return;
        setIsAuthenticated(false);
        setIsCheckingAuth(false);
        if (getStoredAccounts().length === 0) {
          navigate(`/auth/login?redirect=${encodeURIComponent('/link')}`, { replace: true });
        }
      }
    };
    void check();
    return () => {
      active = false;
    };
  }, [navigate, activeUserUuidState]);

  const handleChooseAccount = async (userUuid: string) => {
    try {
      await api.auth.switchAccount(userUuid);
      setActiveUserUuidState(userUuid);
      setStoredAccounts(getStoredAccounts());
    } catch {
      // Ignore; auth check effect handles redirect if needed.
    }
  };

  const handleCodeContinue = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length !== PAIRING_CODE_LENGTH) {
      setError(`Enter the ${PAIRING_CODE_LENGTH}-character code from your device`);
      return;
    }
    setStage('details');
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length !== PAIRING_CODE_LENGTH) {
      setStage('code');
      setError(`Enter the ${PAIRING_CODE_LENGTH}-character code from your device`);
      return;
    }

    setIsLoading(true);
    try {
      await api.devices.linkByCode(trimmed, selectedLocationId || undefined);
      setStage('done');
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
  const visibleAccounts = eligibleAccounts.filter((account) => account.user.uuid !== activeUserUuidState);
  const accountsToShow = visibleAccounts.length > 0 ? visibleAccounts : eligibleAccounts;
  const selectedLocation = locations.find((loc) => loc.id === selectedLocationId);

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

  const formattedCode = code.trim().toUpperCase();

  return (
    <div className="auth-shell">
      <main className="auth-shell__main">
        <Link to="/" className="auth-brand">
          <img src={logo} alt="Ayphr" width={24} height={24} className="auth-brand__logo" />
          <span>Ayphr</span>
        </Link>

        {isCheckingAuth ? (
          <div className="auth-stage">
            <div className="auth-stage__heading">
              <h1>Link a device</h1>
              <p>Checking your session</p>
            </div>
          </div>
        ) : !isAuthenticated ? (
          <div className="auth-stage">
            <div className="auth-stage__heading">
              <h1>Link a device</h1>
              <p>Choose an account to pair this device with</p>
            </div>
            {eligibleAccounts.length > 0 ? (
              <>
                <div className="auth-accounts">
                  {accountsToShow.map((account) => (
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
                          avatarSize={28}
                        />
                      </button>
                      <IconArrowRight size={16} strokeWidth={1.5} className="link-page__row-arrow" aria-hidden="true" />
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
              <p className="auth-stage__meta">Redirecting to sign in</p>
            )}
          </div>
        ) : stage === 'done' ? (
          <div className="auth-stage">
            <div className="auth-steps" aria-label="Step 2 of 2">
              <span className="auth-steps__dot is-done" />
              <span className="auth-steps__dot is-active" />
            </div>
            <div className="auth-stage__heading">
              <h1>Device linked</h1>
              <p>
                Code <strong>{formattedCode}</strong> is now paired
                {selectedLocation ? <> to <strong>{selectedLocation.name}</strong></> : null}.
                {' '}Select <strong>I linked it</strong> on your device to receive the upload token.
              </p>
            </div>
            <button
              type="button"
              className="auth-btn auth-btn--primary sq-btn"
              onClick={() => navigate('/dashboard/devices')}
            >
              <span>Go to devices</span>
              <IconArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        ) : stage === 'code' ? (
          <div className="auth-stage" key="link-code">
            <div className="auth-steps" aria-label="Step 1 of 2">
              <span className="auth-steps__dot is-active" />
              <span className="auth-steps__dot" />
            </div>
            <div className="auth-stage__heading">
              <h1>Link a device</h1>
              <p>Enter the {PAIRING_CODE_LENGTH}-character code displayed on your sensor</p>
            </div>

            {error && (
              <div className="auth-banner auth-banner--error sq-border link-page__error" role="alert">
                <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.5} />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleCodeContinue} className="auth-form">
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
                        autoFocus={i === 0 && typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: fine)').matches)}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={formattedCode.length !== PAIRING_CODE_LENGTH}
              >
                <span>Continue</span>
                <IconArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </form>
          </div>
        ) : (
          <div className="auth-stage" key="link-details">
            <div className="auth-steps" aria-label="Step 2 of 2">
              <span className="auth-steps__dot is-done" />
              <span className="auth-steps__dot is-active" />
            </div>

            <button
              type="button"
              className="auth-back"
              onClick={() => {
                setError(null);
                setStage('code');
              }}
            >
              <IconArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>Change code</span>
            </button>

            <div className="auth-stage__heading">
              <h1>Confirm device details</h1>
              <p>Choose where to assign this sensor before pairing</p>
            </div>

            {error && (
              <div className="auth-banner auth-banner--error sq-border link-page__error" role="alert">
                <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.5} />
                <span>{error}</span>
              </div>
            )}

            <div className="link-page__summary sq-border">
              <div className="link-page__summary-row">
                <span className="link-page__summary-label">Pairing code</span>
                <span className="link-page__summary-value link-page__summary-code">{formattedCode}</span>
              </div>
              <div className="link-page__summary-row">
                <span className="link-page__summary-label">Account</span>
                <span className="link-page__summary-value">{currentUsername || 'Current account'}</span>
              </div>
            </div>

            <form onSubmit={handleLinkSubmit} className="auth-form">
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

              <button
                type="submit"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={isLoading}
              >
                <span>{isLoading ? 'Linking' : 'Link device'}</span>
                {!isLoading && <IconArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />}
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
                        onClick={() => void handleChooseAccount(account.user.uuid)}
                      >
                        <UsernameDisplay
                          username={account.user.username}
                          badges={account.user.badges}
                          country={account.user.country}
                          avatarUrl={account.user.avatarUrl}
                          avatarSize={24}
                        />
                      </button>
                      <IconArrowRight size={16} strokeWidth={1.5} className="link-page__row-arrow" aria-hidden="true" />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <footer className="auth-shell__footer">
          <Link to="/policies/terms">Terms</Link>
          <span aria-hidden="true">·</span>
          <Link to="/policies/privacy">Privacy</Link>
          <span aria-hidden="true">·</span>
          <span>&copy; {new Date().getFullYear()} Ayphr</span>
        </footer>
      </main>
    </div>
  );
};
