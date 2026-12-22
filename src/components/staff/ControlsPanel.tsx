import { useCallback, useEffect, useState } from 'react';
import {
  startAuthentication,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import {
  IconBolt,
  IconKey,
  IconMail,
  IconPower,
  IconShieldLock,
  IconSparkle2,
  IconTerminal2,
  IconUserPlus,
} from '@tabler/icons-react';
import {
  SYSTEM_CONTROL_DEFINITIONS,
  type SystemControlDefinition,
  type SystemControlKey,
  type SystemControls,
  type SystemControlVerificationMethod,
} from '@common';
import { api } from '../../lib/api';
import { queryClient, queryKeys } from '../../lib/query';
import { browserSupportsPasskeys, getPasskeyErrorMessage } from '../../lib/passkeys';
import { Button, CodeInput, Modal, SkeletonRows } from '../common';
import '../settings/SettingsPanel.css';
import '../common/ModalForm.css';
import './ControlsPanel.css';

type PendingChange = {
  control: SystemControlDefinition;
  nextValue: boolean;
};

function controlIcon(key: SystemControlKey) {
  switch (key) {
    case 'globalSignUpsEnabled':
      return <IconUserPlus size={18} strokeWidth={1.6} />;
    case 'irisEnabled':
      return <IconSparkle2 size={18} strokeWidth={1.6} />;
    case 'queriesEnabled':
      return <IconTerminal2 size={18} strokeWidth={1.6} />;
    case 'automationsEnabled':
      return <IconBolt size={18} strokeWidth={1.6} />;
    case 'globalServiceSuspension':
      return <IconPower size={18} strokeWidth={1.6} />;
  }
}

export function ControlsPanel() {
  const [controls, setControls] = useState<SystemControls | null>(null);
  const [hasPasskeys, setHasPasskeys] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pending, setPending] = useState<PendingChange | null>(null);
  const [verifyMethod, setVerifyMethod] = useState<SystemControlVerificationMethod>('email');
  const [emailCode, setEmailCode] = useState('');
  const [emailSentTo, setEmailSentTo] = useState<string | null>(null);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const canUsePasskey = hasPasskeys && browserSupportsPasskeys();

  const loadControls = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const payload = await api.staff.controls.get();
      setControls(payload.controls);
      setHasPasskeys(payload.hasPasskeys);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Failed to load system controls.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadControls();
  }, [loadControls]);

  const closeModal = useCallback(() => {
    if (isSubmitting) return;
    setPending(null);
    setEmailCode('');
    setEmailSentTo(null);
    setModalError(null);
  }, [isSubmitting]);

  const openConfirmation = (control: SystemControlDefinition, nextValue: boolean) => {
    setPending({ control, nextValue });
    setVerifyMethod(canUsePasskey ? 'passkey' : 'email');
    setEmailCode('');
    setEmailSentTo(null);
    setModalError(null);
  };

  const handleSendEmailCode = async () => {
    setIsSendingCode(true);
    setModalError(null);
    try {
      const result = await api.staff.controls.sendEmailCode();
      setEmailSentTo(result.email);
    } catch (error) {
      setModalError(error instanceof Error ? error.message : 'Could not send verification code.');
    } finally {
      setIsSendingCode(false);
    }
  };

  const handleConfirmEmail = async () => {
    if (!pending) return;
    const trimmed = emailCode.trim();
    if (!trimmed) {
      setModalError('Enter the verification code sent to your email.');
      return;
    }

    setIsSubmitting(true);
    setModalError(null);
    try {
      const payload = await api.staff.controls.update({
        key: pending.control.key,
        enabled: pending.nextValue,
        verificationMethod: 'email',
        code: trimmed,
      });
      setControls(payload.controls);
      setHasPasskeys(payload.hasPasskeys);
      void queryClient.invalidateQueries({ queryKey: queryKeys.systemControls() });
      setPending(null);
      setEmailCode('');
      setEmailSentTo(null);
    } catch (error) {
      setModalError(error instanceof Error ? error.message : 'Could not update control.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmPasskey = async () => {
    if (!pending) return;
    setIsSubmitting(true);
    setModalError(null);
    try {
      const { challengeId, options } = await api.staff.controls.passkeyOptions();
      const response = await startAuthentication({
        optionsJSON: options as PublicKeyCredentialRequestOptionsJSON,
      });
      const payload = await api.staff.controls.update({
        key: pending.control.key,
        enabled: pending.nextValue,
        verificationMethod: 'passkey',
        challengeId,
        response,
      });
      setControls(payload.controls);
      setHasPasskeys(payload.hasPasskeys);
      void queryClient.invalidateQueries({ queryKey: queryKeys.systemControls() });
      setPending(null);
    } catch (error) {
      setModalError(getPasskeyErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const isDangerChange = pending ? pending.nextValue === pending.control.dangerWhen : false;

  const updatedLabel =
    controls?.updatedAt
      ? `Last updated ${new Date(controls.updatedAt).toLocaleString()}${
          controls.updatedByUsername ? ` by ${controls.updatedByUsername}` : ''
        }`
      : null;

  return (
    <div className="settings">
      {loadError && (
        <div className="settings__error" role="alert">
          <span>{loadError}</span>
          <Button type="button" variant="secondary" onClick={() => void loadControls()}>
            Retry
          </Button>
        </div>
      )}

      {isLoading && !controls ? (
        <SkeletonRows count={5} />
      ) : controls ? (
        <>
          <div className="settings__options" role="list" aria-label="Platform controls">
            {SYSTEM_CONTROL_DEFINITIONS.map((control) => {
              const checked = controls[control.key];
              const inDangerState = checked === control.dangerWhen;

              return (
                <div
                  key={control.key}
                  role="listitem"
                  className={`settings__option${inDangerState ? ' settings__option--danger' : ''}`}
                >
                  <div className="settings__option-icon" aria-hidden="true">
                    {controlIcon(control.key)}
                  </div>
                  <div className="settings__option-text">
                    <div className="settings__option-title">{control.title}</div>
                    <div className="settings__option-description">{control.description}</div>
                  </div>
                  <div className="settings__option-control">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={control.title}
                      className={`controls__switch${checked ? ' controls__switch--checked' : ''}${
                        inDangerState ? ' controls__switch--danger' : ''
                      }`}
                      onClick={() => openConfirmation(control, !checked)}
                    >
                      <span className="controls__switch-thumb" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {updatedLabel && (
            <div className="controls__meta">
              <IconShieldLock size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>{updatedLabel}</span>
            </div>
          )}
        </>
      ) : null}

      <Modal
        isOpen={Boolean(pending)}
        showCancel={false}
        onClose={closeModal}
        title={pending ? `Confirm: ${pending.control.title}` : 'Confirm change'}
      >
        {pending && (
          <div className="controls__modal-body">
            <p className="controls__modal-summary">
              You are about to turn <strong>{pending.control.title}</strong>{' '}
              <strong>{pending.nextValue ? 'on' : 'off'}</strong>.
            </p>

            {isDangerChange && (
              <p className="controls__modal-warning" role="note">
                {pending.control.key === 'globalServiceSuspension'
                  ? 'Enabling global service suspension will immediately prevent non-staff users from signing in and using the application.'
                  : pending.control.key === 'automationsEnabled'
                    ? 'Disabling automations will pause Alerts, Iris Automations, and Integrations, and stop all alerts from firing for everyone.'
                    : `Disabling ${pending.control.title} will affect all users immediately.`}
              </p>
            )}

            <div className="controls__verify-methods" role="tablist" aria-label="Verification method">
              {canUsePasskey && (
                <Button
                  type="button"
                  role="tab"
                  aria-selected={verifyMethod === 'passkey'}
                  variant={verifyMethod === 'passkey' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setVerifyMethod('passkey');
                    setModalError(null);
                  }}
                >
                  <IconKey size={15} strokeWidth={1.7} />
                  Passkey
                </Button>
              )}
              <Button
                type="button"
                role="tab"
                aria-selected={verifyMethod === 'email'}
                variant={verifyMethod === 'email' ? 'primary' : 'secondary'}
                onClick={() => {
                  setVerifyMethod('email');
                  setModalError(null);
                }}
              >
                <IconMail size={15} strokeWidth={1.7} />
                Email code
              </Button>
            </div>

            {verifyMethod === 'passkey' && canUsePasskey ? (
              <div className="controls__verify-panel">
                <p className="controls__verify-hint">
                  Verify your identity with your passkey to apply this change.
                </p>
                <Button
                  type="button"
                  variant={isDangerChange ? 'danger' : 'primary'}
                  disabled={isSubmitting}
                  onClick={() => void handleConfirmPasskey()}
                >
                  <IconKey size={16} strokeWidth={1.7} />
                  {isSubmitting ? 'Verifying…' : 'Verify with passkey & confirm'}
                </Button>
              </div>
            ) : (
              <div className="controls__verify-panel">
                <p className="controls__verify-hint">
                  {emailSentTo
                    ? `We sent a verification code to ${emailSentTo}.`
                    : 'Send a one-time verification code to your staff email address to apply this change.'}
                </p>
                <div className="controls__code-row">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isSendingCode || isSubmitting}
                    onClick={() => void handleSendEmailCode()}
                  >
                    {isSendingCode ? 'Sending…' : emailSentTo ? 'Resend code' : 'Send email code'}
                  </Button>
                </div>
                {emailSentTo && (
                  <CodeInput
                    value={emailCode}
                    onChange={setEmailCode}
                    disabled={isSubmitting}
                  />
                )}
              </div>
            )}

            {modalError && (
              <div className="settings__error" role="alert">
                {modalError}
              </div>
            )}

            <div className="modal-form__actions">
              <Button type="button" variant="secondary" disabled={isSubmitting} onClick={closeModal}>
                Cancel
              </Button>
              {verifyMethod === 'email' && (
                <Button
                  type="button"
                  variant={isDangerChange ? 'danger' : 'primary'}
                  disabled={isSubmitting || !emailSentTo || !emailCode.trim()}
                  onClick={() => void handleConfirmEmail()}
                >
                  {isSubmitting ? 'Applying…' : 'Confirm change'}
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
