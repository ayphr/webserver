import { Modal } from './Modal';
import { Button } from './Button';
import { CopyableField } from './CopyableField';
import type { DomainChallengePayload } from '@common';
import './ModalForm.css';

export interface DnsChallengeModalProps {
  isOpen: boolean;
  onClose: () => void;
  challenge: DomainChallengePayload | null;
  onCheck: () => void;
  isChecking: boolean;
  error: string | null;
  success: boolean;
}

export const DnsChallengeModal = ({
  isOpen,
  onClose,
  challenge,
  onCheck,
  isChecking,
  error,
  success,
}: DnsChallengeModalProps) => {
  const recordName =
    challenge?.recordName ?? challenge?.txtName ?? challenge?.name ?? '';
  const recordValue =
    challenge?.recordValue ?? challenge?.txtValue ?? challenge?.value ?? challenge?.token ?? '';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Verify website ownership"
      footer={success ? (
        <Button onClick={onClose}>Done</Button>
      ) : (
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={() => void onCheck()} isLoading={isChecking} disabled={isChecking}>
            Check
          </Button>
        </>
      )}
    >
      <div className="modal-form__body">
        {success ? (
          <p className="modal-form__hint">Verification succeeded. Your website is now verified.</p>
        ) : (
          <>
            <p className="modal-form__hint">Add the following TXT record to your DNS, then click Check.</p>
            <CopyableField label="TXT name" value={recordName} />
            <CopyableField label="TXT value" value={recordValue} />
            {error && (
              <div className="modal-form__section" role="alert">
                <div className="modal-form__error">{error}</div>
                <p className="modal-form__meta">DNS changes can take a few minutes to propagate.</p>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};
