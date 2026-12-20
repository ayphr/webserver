import { useNavigate } from 'react-router-dom';
import { IconAlertCircle } from '@tabler/icons-react';
import { Button, Card, CardBody, CardHeader } from '../../components/common';
import { useSeasonalTouches } from '../../hooks/useSeasonalTouches';
import { getActiveUserUuid, getStoredAccounts } from '../../lib/accounts';
import { getHolidayNotFoundCopy, getHolidayPhase } from '../../lib/holiday';
import './NotFoundPage.css';

export const NotFoundPage = () => {
  const navigate = useNavigate();
  const activeUserUuid = getActiveUserUuid();
  const isSignedIn = Boolean(activeUserUuid && getStoredAccounts().some((account) => account.user.uuid === activeUserUuid));
  const { enabled: seasonalTouchesEnabled } = useSeasonalTouches();
  const holidayCopy = seasonalTouchesEnabled
    ? getHolidayNotFoundCopy(getHolidayPhase())
    : null;

  return (
    <div className="not-found-page">
      <div className="not-found-page__container">
        <Card elevated className="not-found-page__card">
          <CardHeader>
            <h1>{holidayCopy?.title ?? 'Page not found'}</h1>
            <p>{holidayCopy?.message ?? 'The page you’re looking for doesn’t exist or has moved.'}</p>
          </CardHeader>
          <CardBody>
            <div className="not-found-page__icon" aria-hidden="true">
              <IconAlertCircle size={48} strokeWidth={1.5} />
            </div>
            <p className="not-found-page__hint">
              If you followed an email or invite link, it may have expired. Sign in and check your dashboard for the latest link.
            </p>
            <div className="not-found-page__actions">
              {isSignedIn && (
                <Button variant="primary" onClick={() => navigate('/dashboard')}>
                  Back to dashboard
                </Button>
              )}
              <Button variant={isSignedIn ? 'secondary' : 'primary'} onClick={() => navigate('/')}>
                Go home
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
};
