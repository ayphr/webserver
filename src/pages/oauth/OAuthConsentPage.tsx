import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { IconAlertCircle, IconArrowRight } from '@tabler/icons-react';
import type { OAuthConsentDetailsPayload } from '@common';
import { api } from '../../lib/api';
import { Select } from '../../components/common';
import logo from '../../assets/logo.svg';
import '../auth/AuthPage.css';
import '../link/LinkPage.css';

const ACCESS_OPTIONS = [
  { value: 'read', label: 'Read-only (mcp:read)' },
  { value: 'write', label: 'Read & write (mcp:read mcp:write)' },
];

export const OAuthConsentPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [details, setDetails] = useState<OAuthConsentDetailsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [accessMode, setAccessMode] = useState<'read' | 'write'>('read');

  const clientId = searchParams.get('client_id') ?? '';
  const redirectUri = searchParams.get('redirect_uri') ?? '';
  const state = searchParams.get('state') ?? '';
  const codeChallenge = searchParams.get('code_challenge') ?? '';
  const codeChallengeMethod = searchParams.get('code_challenge_method') ?? '';
  const resource = searchParams.get('resource') ?? '';

  useEffect(() => {
    let active = true;
    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        await api.auth.me();
      } catch {
        if (!active) return;
        const next = `${window.location.pathname}${window.location.search}`;
        navigate(`/auth/login?redirect=${encodeURIComponent(next)}`, { replace: true });
        return;
      }

      try {
        const data = await api.mcp.getConsentDetails(searchParams);
        if (!active) return;
        setDetails(data);
        const requestedWrite = data.allowWrites && data.requestedScopes.includes('mcp:write');
        setAccessMode(requestedWrite ? 'write' : 'read');
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load authorization request');
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [navigate, searchParams]);

  const handleApprove = async () => {
    if (!details) return;
    setIsSubmitting(true);
    setError(null);
    const scopes = accessMode === 'write' && details.allowWrites
      ? ['mcp:read', 'mcp:write', 'offline_access']
      : ['mcp:read', 'offline_access'];
    try {
      const { redirectTo } = await api.mcp.approveConsent({
        clientId,
        redirectUri,
        teamId: details.teamId,
        scope: scopes.join(' '),
        state,
        codeChallenge,
        codeChallengeMethod,
        resource: resource || undefined,
      });
      window.location.assign(redirectTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to authorize client');
      setIsSubmitting(false);
    }
  };

  const handleDeny = () => {
    if (!redirectUri) {
      navigate('/dashboard/team');
      return;
    }
    try {
      const url = new URL(redirectUri);
      url.searchParams.set('error', 'access_denied');
      if (state) url.searchParams.set('state', state);
      window.location.assign(url.toString());
    } catch {
      navigate('/dashboard/team');
    }
  };

  return (
    <div className="auth-shell">
      <main className="auth-shell__main">
        <Link to="/" className="auth-brand">
          <img src={logo} alt="Ayphr" width={24} height={24} className="auth-brand__logo" />
          <span>Ayphr</span>
        </Link>

        {isLoading ? (
          <div className="auth-stage">
            <div className="auth-stage__heading">
              <h1>Authorize MCP client</h1>
              <p>Checking your session and request</p>
            </div>
          </div>
        ) : error && !details ? (
          <div className="auth-stage">
            <div className="auth-stage__heading">
              <h1>Authorization unavailable</h1>
              <p>This client connection request could not be verified</p>
            </div>
            <div className="auth-banner auth-banner--error sq-border link-page__error" role="alert">
              <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.5} />
              <span>{error}</span>
            </div>
            <button
              type="button"
              className="auth-btn auth-btn--secondary sq-border"
              onClick={() => navigate('/dashboard/team')}
            >
              Back to team
            </button>
          </div>
        ) : details ? (
          <div className="auth-stage">
            <div className="auth-stage__heading">
              <h1>Authorize {details.clientName}</h1>
              <p>
                Allow this MCP client to access <strong>{details.teamName}</strong> using your
                {' '}<strong>{details.currentRole}</strong> permissions.
              </p>
            </div>

            {error && (
              <div className="auth-banner auth-banner--error sq-border link-page__error" role="alert">
                <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.5} />
                <span>{error}</span>
              </div>
            )}

            <div className="link-page__summary sq-border">
              <div className="link-page__summary-row">
                <span className="link-page__summary-label">Client</span>
                <span className="link-page__summary-value">{details.clientName}</span>
              </div>
              <div className="link-page__summary-row">
                <span className="link-page__summary-label">Team</span>
                <span className="link-page__summary-value">{details.teamName}</span>
              </div>
              <div className="link-page__summary-row">
                <span className="link-page__summary-label">Role</span>
                <span className="link-page__summary-value">
                  {details.currentRole.charAt(0).toUpperCase() + details.currentRole.slice(1)}
                </span>
              </div>
            </div>

            <div className="auth-form">
              {details.allowWrites ? (
                <Select
                  label="Access level"
                  value={accessMode}
                  onChange={(e) => setAccessMode(e.target.value === 'write' ? 'write' : 'read')}
                  options={ACCESS_OPTIONS}
                  fullWidth
                />
              ) : (
                <p className="auth-stage__meta">
                  Your team currently restricts MCP clients to read-only access (<code>mcp:read</code>).
                </p>
              )}

              <button
                type="button"
                className="auth-btn auth-btn--primary sq-btn"
                disabled={isSubmitting}
                onClick={() => void handleApprove()}
              >
                <span>{isSubmitting ? 'Authorizing' : 'Allow access'}</span>
                {!isSubmitting && <IconArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />}
              </button>

              <button
                type="button"
                className="auth-btn auth-btn--secondary sq-border"
                disabled={isSubmitting}
                onClick={handleDeny}
              >
                Deny
              </button>
            </div>
          </div>
        ) : null}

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
