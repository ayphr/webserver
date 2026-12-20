import { useEffect, useState } from 'react';
import { IconAlertCircle } from '@tabler/icons-react';
import {
  dismissServerError,
  getActiveServerError,
  subscribeServerErrors,
  type AppBannerError,
} from '../../lib/serverErrors';
import { Button } from './Button';
import './AppBanner.css';

export type AppBannerProps = {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  isActionLoading?: boolean;
  onDismiss?: () => void;
  variant?: 'fixed' | 'absolute';
};

export const AppBanner = ({
  title,
  message,
  actionLabel,
  onAction,
  isActionLoading = false,
  onDismiss,
  variant = 'fixed',
}: AppBannerProps) => (
  <div
    className={`app-banner${variant === 'absolute' ? ' app-banner--absolute' : ''}`}
    role="alert"
  >
    <IconAlertCircle aria-hidden="true" size={18} strokeWidth={1.75} />
    <div className="app-banner__body">
      <strong className="app-banner__title">{title}</strong>
      <span className="app-banner__message">{message}</span>
    </div>
    <div className="app-banner__actions">
      {onAction && actionLabel && (
        <Button
          variant="secondary"
          onClick={onAction}
          isLoading={isActionLoading}
          disabled={isActionLoading}
        >
          {actionLabel}
        </Button>
      )}
      {onDismiss && (
        <Button variant="secondary" onClick={onDismiss} disabled={isActionLoading}>
          Dismiss
        </Button>
      )}
    </div>
  </div>
);

export const AppErrorBanner = () => {
  const [error, setError] = useState<AppBannerError | null>(getActiveServerError);

  useEffect(() => subscribeServerErrors(setError), []);

  if (!error) return null;

  return (
    <AppBanner
      variant="fixed"
      title={error.title}
      message={error.message}
      actionLabel={error.actionLabel}
      onAction={error.onAction ? () => {
        const action = error.onAction;
        dismissServerError(error.id);
        action?.();
      } : undefined}
      onDismiss={() => dismissServerError(error.id)}
    />
  );
};
