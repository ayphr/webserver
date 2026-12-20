import { useState } from 'react';
import { api } from '../../lib/api';
import { Modal, Button } from './index';
import './ModalForm.css';
import { formatDuration, parseDuration } from '@common';
import type { Punishment } from '@common';

export interface PunishModalProps {
  userUuid: string;
  username: string;
  isOpen: boolean;
  onClose: () => void;
  onPunish?: (punishment: Punishment) => void;
  isSelfPunishment?: boolean;
  onSelfPunishment?: () => void;
}

/** Parses a compact duration into minutes, or -1 for a permanent punishment. */
function parseDurationMinutes(input: string): number | undefined {
  if (input.trim().toLowerCase() === 'permanent') return -1;
  const seconds = parseDuration(input, 'm');
  if (seconds === undefined) return undefined;
  return Math.max(1, Math.round(seconds / 60));
}

function formatDurationMinutes(minutes: number | undefined): string {
  if (minutes === undefined) return 'Empty';
  if (minutes === -1) return 'Permanent';
  return formatDuration(minutes * 60);
}

export const PunishModal: React.FC<PunishModalProps> = ({
  userUuid,
  username,
  isOpen,
  onClose,
  onPunish,
  isSelfPunishment = false,
  onSelfPunishment,
}) => {
  const [durationInput, setDurationInput] = useState('1d');
  const [reason, setReason] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const durationMinutes = parseDurationMinutes(durationInput);
  const durationFormatted = formatDurationMinutes(durationMinutes);
  const isValidDuration = durationMinutes !== undefined;
  const isConfirmDisabled = !reason.trim() || !durationInput.trim() || !isValidDuration;

  const handlePunish = async () => {
    if (!reason.trim()) {
      setError('Reason is required');
      return;
    }

    if (!durationInput.trim() || !isValidDuration) {
      setError('Valid duration is required');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const punishment = await api.staff.punishments.issue({
        userUuid,
        reason,
        durationMinutes,
      });

      if (isSelfPunishment) {
        onSelfPunishment?.();
      } else {
        onPunish?.(punishment);
      }
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to issue punishment';
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Suspend ${username}`}
      size="md"
      footer={(
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={isLoading}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={handlePunish}
            isLoading={isLoading}
            disabled={isLoading || isConfirmDisabled}
          >
            Confirm
          </Button>
        </>
      )}
    >
      <div className="modal-form__body">
        <div className="modal-form__section">
          <label className="modal-form__label">Duration</label>
          <div className="modal-form__presets">
            {[
              { label: '1 hour', value: '1h' },
              { label: '1 day', value: '1d' },
              { label: '3 days', value: '3d' },
              { label: '1 week', value: '1w' },
              { label: '2 weeks', value: '2w' },
              { label: 'Permanent', value: 'permanent' },
            ].map((preset) => (
              <button
                key={preset.value}
                type="button"
                className={`modal-form__preset ${durationInput === preset.value ? 'modal-form__preset--active' : ''}`}
                onClick={() => setDurationInput(preset.value)}
                disabled={isLoading}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <p className="modal-form__note">Or enter a custom duration (e.g. 1w2d3h, 30m) or &quot;permanent&quot;</p>
          <div className="modal-form__row">
            <input
              id="duration"
              type="text"
              className="modal-form__input"
              value={durationInput}
              onChange={(e) => setDurationInput(e.target.value)}
              disabled={isLoading}
              placeholder="e.g., 1d or 1w2d"
            />
            <div className="modal-form__display">
              {durationFormatted}
            </div>
          </div>
        </div>

        <div className="modal-form__section">
          <label htmlFor="reason" className="modal-form__label">Reason</label>
          <textarea
            id="reason"
            className="modal-form__textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={isLoading}
            placeholder="Explain the suspension..."
            rows={4}
          />
        </div>

        {error && <div className="modal-form__error" role="alert">{error}</div>}
      </div>
    </Modal>
  );
};
