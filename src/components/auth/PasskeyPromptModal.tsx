import { IconFingerprint } from '@tabler/icons-react';
import { Modal } from '../common';

export interface PasskeyPromptModalProps {
  isOpen: boolean;
  isBusy: boolean;
  error: string | null;
  onSetup: () => void | boolean | Promise<void | boolean>;
  onDismiss: () => void;
}

export const PasskeyPromptModal = ({ isOpen, isBusy, error, onSetup, onDismiss }: PasskeyPromptModalProps) => (
  <Modal
    isOpen={isOpen}
    onClose={onDismiss}
    onConfirm={onSetup}
    title="Add a passkey"
    confirmText="Set up passkey"
    cancelText="Not now"
    confirmDisabled={isBusy}
    showCancel
  >
    <p>
      Sign in faster next time with your fingerprint, face, or security key. Your password still works.
    </p>
    {error && <p className="auth-form__error-banner" role="alert">{error}</p>}
    <p className="auth-form__code-expiry">
      <IconFingerprint size={16} strokeWidth={1.75} aria-hidden="true" /> You can also add one later in Settings → Security.
    </p>
  </Modal>
);
