import type { ReactNode } from 'react';
import { IconAlertTriangle } from '@tabler/icons-react';
import { Button } from './Button';
import './ControlDisabledNotice.css';

export interface ControlDisabledNoticeProps {
  title: string;
  description: string;
  icon?: ReactNode;
  updatedAt?: string;
  fullPage?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  staffHint?: boolean;
  onManageControls?: () => void;
}

export function ControlDisabledNotice({
  title,
  description,
  icon,
  updatedAt,
  fullPage = false,
  actionLabel,
  onAction,
  staffHint = false,
  onManageControls,
}: ControlDisabledNoticeProps) {
  const updatedText = updatedAt ? new Date(updatedAt).toLocaleString() : null;

  return (
    <div
      className={`control-disabled${fullPage ? ' control-disabled--full' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="control-disabled__icon" aria-hidden="true">
        {icon ?? <IconAlertTriangle size={24} strokeWidth={1.7} />}
      </div>
      <h2 className="control-disabled__title">{title}</h2>
      <p className="control-disabled__description">{description}</p>
      {updatedText && (
        <p className="control-disabled__meta">Status updated {updatedText}</p>
      )}
      {staffHint && (
        <p className="control-disabled__meta">
          As a staff member, you can re-enable this in Staff → Controls.
        </p>
      )}
      {(actionLabel && onAction) || (staffHint && onManageControls) ? (
        <div className="control-disabled__actions">
          {staffHint && onManageControls && (
            <Button type="button" variant="primary" onClick={onManageControls}>
              Open Controls
            </Button>
          )}
          {actionLabel && onAction && (
            <Button type="button" variant="secondary" onClick={onAction}>
              {actionLabel}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
