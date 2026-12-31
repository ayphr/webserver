import { EMAIL_CODE_LENGTH, type FeatureFlagStepUpPayload } from '@common';
import { browserSupportsPasskeys } from '../../../lib/passkeys';
import { Button, CodeInput, Modal } from '../../common';

export type PendingStepUpAction = {
  title: string;
  summary: string;
  danger?: boolean;
  execute: (stepUp: FeatureFlagStepUpPayload) => Promise<void>;
};

export function StepUpModal({
  action,
  hasPasskeys,
  method,
  code,
  emailSent,
  error,
  isBusy,
  onClose,
  onMethodChange,
  onCodeChange,
  onSendEmail,
  onVerifyEmail,
  onVerifyPasskey,
}: {
  action: PendingStepUpAction | null;
  hasPasskeys: boolean;
  method: 'email' | 'passkey';
  code: string;
  emailSent: boolean;
  error: string | null;
  isBusy: boolean;
  onClose: () => void;
  onMethodChange: (method: 'email' | 'passkey') => void;
  onCodeChange: (code: string) => void;
  onSendEmail: () => void;
  onVerifyEmail: () => void;
  onVerifyPasskey: () => void;
}) {
  return (
    <Modal
      isOpen={action !== null}
      onClose={() => !isBusy && onClose()}
      onConfirm={method === 'email' ? onVerifyEmail : onVerifyPasskey}
      title={action?.title ?? 'Verify action'}
      confirmText={isBusy ? 'Verifying…' : method === 'passkey' ? 'Verify with passkey' : 'Verify'}
      confirmDisabled={isBusy || (method === 'email' && code.length !== EMAIL_CODE_LENGTH)}
      isDangerous={action?.danger}
    >
      <div className="ff-modal-stack">
        <p className="ff-stepup-summary">{action?.summary}</p>
        {error && <div className="ff-error" role="alert">{error}</div>}
        <div className="ff-inline-actions">
          {hasPasskeys && browserSupportsPasskeys() && (
            <Button variant={method === 'passkey' ? 'primary' : 'secondary'} onClick={() => onMethodChange('passkey')}>
              Passkey
            </Button>
          )}
          <Button variant={method === 'email' ? 'primary' : 'secondary'} onClick={() => onMethodChange('email')}>
            Email code
          </Button>
        </div>

        {method === 'email' && (
          <div className="ff-strategy-stack">
            <div className="ff-inline-actions">
              <Button variant="secondary" isLoading={isBusy} onClick={onSendEmail}>
                {emailSent ? 'Resend code' : 'Send code to email'}
              </Button>
            </div>
            {emailSent && <CodeInput value={code} onChange={onCodeChange} autoFocus />}
          </div>
        )}
      </div>
    </Modal>
  );
}
