import { useEffect, useState } from 'react';
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react';
import type { Punishment } from '@common';
import { formatDisplayDate } from '../../lib/date';
import { Button, ProgressBar } from '../../components/common';

function PunishmentCountdown({ endsAt, isPermanent }: Readonly<{ endsAt: Date | null; isPermanent: boolean }>) {
  const [timeLeft, setTimeLeft] = useState('');

  useEffect(() => {
    const update = () => {
      if (isPermanent) {
        setTimeLeft('Permanent');
        return;
      }

      const now = Date.now();
      const end = endsAt!.getTime();
      const diff = end - now;

      if (diff <= 0) {
        setTimeLeft('Expired');
        return;
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

      if (days > 0) {
        setTimeLeft(`${days}d ${hours}h`);
      } else if (hours > 0) {
        setTimeLeft(`${hours}h ${minutes}m`);
      } else {
        setTimeLeft(`${minutes}m`);
      }
    };

    update();
    const interval = setInterval(update, 60000);
    return () => clearInterval(interval);
  }, [endsAt, isPermanent]);

  return <span className="dashboard-page__countdown" aria-live="polite" aria-atomic="true">{timeLeft}</span>;
}

export type SuspendedViewProps = {
  activeSuspension: Punishment;
  suspensionProgress: number | null;
  isStaff: boolean;
  isLiftingPunishment: boolean;
  onRequestLift: () => void;
};

export function SuspendedView({
  activeSuspension,
  suspensionProgress,
  isStaff,
  isLiftingPunishment,
  onRequestLift,
}: SuspendedViewProps) {
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  return (
    <>
      <div className="dashboard-page__suspension-card">
        <div className="dashboard-page__suspension-card__header">
          <span className="dashboard-page__suspension-card__countdown">
            <PunishmentCountdown
              endsAt={activeSuspension.endsAt}
              isPermanent={activeSuspension.endsAt === null}
            />
          </span>
          <span className="dashboard-page__suspension-card__countdown-label">remaining</span>
        </div>
        <div className="dashboard-page__suspension-card__reason">
          <span className="dashboard-page__suspension-card__label">Reason</span>
          <p className="dashboard-page__suspension-card__reason-text">{activeSuspension.reason}</p>
        </div>
        {suspensionProgress !== null && (
          <div className="dashboard-page__suspension-card__progress">
            <div className="dashboard-page__suspension-card__progress-bar">
              <ProgressBar value={suspensionProgress} color="var(--status-error)" />
            </div>
            <span className="dashboard-page__suspension-card__progress-label">{Math.round(suspensionProgress)}% elapsed</span>
          </div>
        )}
        <button
          type="button"
          className="dashboard-page__suspension-card__toggle"
          onClick={() => setIsDetailsOpen((open) => !open)}
          aria-expanded={isDetailsOpen}
          aria-controls="suspension-details"
        >
          {isDetailsOpen ? 'Hide details' : 'More info'}
          {isDetailsOpen ? <IconChevronUp size={14} aria-hidden="true" /> : <IconChevronDown size={14} aria-hidden="true" />}
        </button>
        <div
          className={`dashboard-page__suspension-card__meta-collapse${isDetailsOpen ? ' is-open' : ''}`}
          id="suspension-details"
          aria-hidden={!isDetailsOpen}
        >
          <div className="dashboard-page__suspension-card__meta">
            <div>
              <span className="dashboard-page__suspension-card__label">Issued by</span>
              <span className="dashboard-page__suspension-card__value">{activeSuspension.issuedByUsername}</span>
            </div>
            <div>
              <span className="dashboard-page__suspension-card__label">Issued</span>
              <span className="dashboard-page__suspension-card__value">{formatDisplayDate(activeSuspension.issuedAt)}</span>
            </div>
            <div>
              <span className="dashboard-page__suspension-card__label">Ends</span>
              <span className="dashboard-page__suspension-card__value">
                {activeSuspension.endsAt ? formatDisplayDate(activeSuspension.endsAt) : 'Permanent'}
              </span>
            </div>
          </div>
        </div>
      </div>
      {isStaff && (
        <Button
          onClick={onRequestLift}
          isLoading={isLiftingPunishment}
          disabled={isLiftingPunishment}
          variant="danger"
          className="dashboard-page__lift-button"
        >
          Lift Suspension
        </Button>
      )}
    </>
  );
}
