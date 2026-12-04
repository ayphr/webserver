import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Card, CardBody, CardFooter, CardHeader } from '../../components/common';
import { api } from '../../lib/api';
import type { ChillAuthorizationRequest } from '../../lib/api/oauth';
import './ChillConsentPage.css';

const SCOPE_LABELS: Record<ChillAuthorizationRequest['scopes'][number], string> = {
  'chill.save.read': 'Read your cloud save',
  'chill.save.write': 'Update your cloud save',
};

export function ChillConsentPage() {
  const [searchParams] = useSearchParams();
  const requestId = searchParams.get('request_id');
  const [authorization, setAuthorization] = useState<ChillAuthorizationRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [decision, setDecision] = useState<'allow' | 'deny' | null>(null);

  useEffect(() => {
    let active = true;
    if (!requestId) {
      setError('This authorization request is missing or invalid. Return to Chill and start again.');
      setIsLoading(false);
      return () => {
        active = false;
      };
    }

    setIsLoading(true);
    setError(null);
    void api.oauth.getChillAuthorizationRequest(requestId)
      .then((result) => {
        if (active) setAuthorization(result);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error
            ? cause.message
            : 'We could not load this authorization request. Return to Chill and start again.');
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [requestId]);

  const respond = async (approve: boolean) => {
    if (!requestId || decision) return;
    setDecision(approve ? 'allow' : 'deny');
    setError(null);
    try {
      const { redirect_uri: redirectUri } = await api.oauth.respondToChillAuthorization({
        request_id: requestId,
        approve,
      });
      const callback = new URL(redirectUri);
      if (!['https:', 'http:'].includes(callback.protocol) || callback.username || callback.password) {
        throw new Error('The authorization service returned an invalid callback.');
      }
      window.location.assign(callback.toString());
    } catch (cause) {
      setDecision(null);
      setError(cause instanceof Error
        ? cause.message
        : 'We could not complete this request. Please try again.');
    }
  };

  return (
    <main className="chill-consent">
      <div className="chill-consent__container">
        <p className="chill-consent__brand">Ayphr account connection</p>
        <Card className="chill-consent__card">
          <CardHeader>
            <h1>Connect Chill to Ayphr</h1>
            <p>Review what Chill can access before you continue.</p>
          </CardHeader>
          <CardBody>
            {isLoading ? (
              <p className="chill-consent__status" role="status">Checking your Ayphr account…</p>
            ) : error ? (
              <div className="chill-consent__error" role="alert">
                <p>{error}</p>
                <Link to="/dashboard">Open your Ayphr account</Link>
              </div>
            ) : authorization ? (
              <>
                <p className="chill-consent__account">
                  Signed in as <strong>{authorization.account.username}</strong>
                </p>
                <p className="chill-consent__description">
                  Allow Chill to access your Ayphr cloud save. Chill will not receive your Ayphr password or account session token.
                </p>
                <ul className="chill-consent__scopes">
                  {authorization.scopes.map((scope) => (
                    <li key={scope}>{SCOPE_LABELS[scope]}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </CardBody>
          <CardFooter className="chill-consent__actions">
            {authorization && !error ? (
              <>
                <Button
                  variant="secondary"
                  disabled={Boolean(decision)}
                  isLoading={decision === 'deny'}
                  onClick={() => void respond(false)}
                >
                  Cancel
                </Button>
                <Button
                  disabled={Boolean(decision)}
                  isLoading={decision === 'allow'}
                  onClick={() => void respond(true)}
                >
                  Allow Chill
                </Button>
              </>
            ) : null}
          </CardFooter>
        </Card>
        <p className="chill-consent__footnote">
          You can close this page without connecting your account.
        </p>
      </div>
    </main>
  );
}
