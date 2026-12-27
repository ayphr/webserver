import { SkeletonRows } from '../common/Skeleton';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { BulkActionBar, Button, Checkbox, ConfirmDialog, Input, Modal, Select, Tooltip, useBulkSelection } from '../common';
import {
  IconPlugConnected,
  IconBrandDiscord,
  IconBrandSlack,
  IconDeviceMobile,
  IconPlus,
  IconTrash,
  IconEdit,
  IconSend,
  IconShieldCheck,
} from '@tabler/icons-react';
import type { Integration, IntegrationProvider, IntegrationCreateRequest, IntegrationUpdateRequest } from '@common';
import './IntegrationsPanel.css';

const SMS_RESEND_COOLDOWN_SECONDS = 60;

type Draft = {
  name: string;
  provider: IntegrationProvider;
  webhookUrl: string;
  phoneNumber: string;
};

const emptyDraft: Draft = {
  name: '',
  provider: 'discord',
  webhookUrl: '',
  phoneNumber: '',
};

function providerIcon(provider: IntegrationProvider) {
  switch (provider) {
    case 'discord':
      return <IconBrandDiscord size={18} />;
    case 'slack':
      return <IconBrandSlack size={18} />;
    case 'sms':
      return <IconDeviceMobile size={18} />;
    default:
      return <IconPlugConnected size={18} />;
  }
}

function formatAustralianMobile(phoneNumber?: string): string {
  if (!phoneNumber) return '';
  const digits = phoneNumber.replace(/\D/g, '');
  const local = digits.startsWith('614') && digits.length === 11
    ? `0${digits.slice(2)}`
    : digits;
  if (/^04\d{8}$/.test(local)) {
    return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  }
  return phoneNumber;
}

function isValidAustralianMobileInput(value: string): boolean {
  const cleaned = value.replace(/[\s()-]/g, '');
  return /^(?:04\d{8}|\+?614\d{8})$/.test(cleaned);
}

function formatUtcResetDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function IntegrationsPanel({ isManager = false }: { isManager?: boolean }) {
  const queryClient = useQueryClient();
  const integrationsQuery = useQuery({
    queryKey: ['integrations', 'mine'],
    queryFn: () => api.integrations.listMine(),
  });
  const smsUsageQuery = useQuery({
    queryKey: ['integrations', 'sms-usage'],
    queryFn: () => api.integrations.getSmsUsage(),
  });

  const integrations = integrationsQuery.data ?? [];
  const smsUsage = smsUsageQuery.data ?? null;
  const isLoading = !integrationsQuery.data && integrationsQuery.isPending;
  const queryError = integrationsQuery.error instanceof Error
    ? integrationsQuery.error.message
    : integrationsQuery.error
      ? 'Failed to load integrations'
      : null;

  const [error, setError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<Integration | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [formError, setFormError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const integrationSelection = useBulkSelection<string>();
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isBulkWorking, setIsBulkWorking] = useState(false);

  const [verifyTarget, setVerifyTarget] = useState<Integration | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<string | null>(null);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [resendAvailableAt, setResendAvailableAt] = useState<Record<string, number>>({});
  const [cooldownNow, setCooldownNow] = useState(() => Date.now());

  const activeVerifyId = verifyTarget?.id ?? null;
  const activeResendUntil = activeVerifyId ? (resendAvailableAt[activeVerifyId] ?? 0) : 0;
  const resendCooldown = activeResendUntil > cooldownNow
    ? Math.ceil((activeResendUntil - cooldownNow) / 1000)
    : 0;

  useEffect(() => {
    if (!activeVerifyId || activeResendUntil <= Date.now()) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setCooldownNow(now);
      if (now >= activeResendUntil) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeVerifyId, activeResendUntil]);

  const invalidateIntegrations = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['integrations', 'mine'] }),
      queryClient.invalidateQueries({ queryKey: ['integrations', 'sms-usage'] }),
    ]);
  };

  const canUseSms = Boolean(smsUsage && smsUsage.maxNumbers > 0);
  const smsCapReached = Boolean(smsUsage && smsUsage.usedNumbers >= smsUsage.maxNumbers);
  const smsLimitReached = Boolean(smsUsage && smsUsage.limit > 0 && smsUsage.used >= smsUsage.limit);
  const smsProgressPct = smsUsage && smsUsage.limit > 0
    ? Math.min(100, Math.round((smsUsage.used / smsUsage.limit) * 100))
    : 0;

  const providerOptions = [
    { value: 'discord', label: 'Discord' },
    { value: 'slack', label: 'Slack' },
    { value: 'webhook', label: 'Custom webhook' },
    {
      value: 'sms',
      label: canUseSms
        ? smsCapReached && (!editing || editing.provider !== 'sms')
          ? 'SMS (Australian mobile — limit reached)'
          : 'SMS (Australian mobile)'
        : 'SMS (Pro / Business)',
      disabled: !canUseSms || (smsCapReached && (!editing || editing.provider !== 'sms')),
    },
  ];

  const effectiveError = error ?? queryError;

  const openCreate = () => {
    setEditing(null);
    setDraft(emptyDraft);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEdit = (item: Integration) => {
    setEditing(item);
    setDraft({
      name: item.name,
      provider: item.provider,
      webhookUrl: item.webhookUrl ?? '',
      phoneNumber: formatAustralianMobile(item.phoneNumber),
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const openVerify = (item: Integration) => {
    setVerifyTarget(item);
    setVerifyCode('');
    setVerifyError(null);
    setVerifyStatus(null);
    setCooldownNow(Date.now());
  };

  const closeVerify = () => {
    setVerifyTarget(null);
    setVerifyCode('');
    setVerifyError(null);
    setVerifyStatus(null);
  };

  const handleSendCode = async () => {
    if (!verifyTarget || isSendingCode || resendCooldown > 0) return;
    setIsSendingCode(true);
    setVerifyError(null);
    setVerifyStatus(null);
    try {
      await api.integrations.sendSmsCode(verifyTarget.id);
      const now = Date.now();
      setCooldownNow(now);
      setResendAvailableAt((prev) => ({
        ...prev,
        [verifyTarget.id]: now + SMS_RESEND_COOLDOWN_SECONDS * 1000,
      }));
      setVerifyStatus('Verification code sent. Enter the 6-digit code below.');
      await queryClient.invalidateQueries({ queryKey: ['integrations', 'sms-usage'] });
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Failed to send verification code');
    } finally {
      setIsSendingCode(false);
    }
  };

  const handleVerifyConfirm = async (): Promise<boolean> => {
    if (!verifyTarget) return false;
    const code = verifyCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setVerifyError('Enter the 6-digit verification code');
      return false;
    }
    setVerifyError(null);
    try {
      await api.integrations.verifySmsCode(verifyTarget.id, code);
      await invalidateIntegrations();
      closeVerify();
      return true;
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Failed to verify code');
      return false;
    }
  };

  const handleSave = async (): Promise<boolean> => {
    const name = draft.name.trim();
    setFormError(null);
    if (!name) {
      setFormError('Name is required');
      return false;
    }

    if (draft.provider === 'sms') {
      const phoneNumber = draft.phoneNumber.trim();
      if (!phoneNumber) {
        setFormError('Australian mobile number is required');
        return false;
      }
      if (!isValidAustralianMobileInput(phoneNumber)) {
        setFormError('Enter a valid Australian mobile number (e.g. 0412 345 678)');
        return false;
      }

      try {
        if (editing) {
          const input: IntegrationUpdateRequest = {
            name,
            phoneNumber,
          };
          await api.integrations.update(editing.id, input);
        } else {
          const input: IntegrationCreateRequest = {
            name,
            provider: 'sms',
            phoneNumber,
          };
          await api.integrations.create(input);
        }
        await invalidateIntegrations();
        setIsModalOpen(false);
        return true;
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Failed to save integration');
        return false;
      }
    }

    const url = draft.webhookUrl.trim();
    if (!url) {
      setFormError('Webhook URL is required');
      return false;
    }
    try {
      new URL(url);
    } catch {
      setFormError('Invalid webhook URL');
      return false;
    }

    try {
      if (editing) {
        const input: IntegrationUpdateRequest = {
          name,
          provider: draft.provider,
          webhookUrl: url,
        };
        await api.integrations.update(editing.id, input);
      } else {
        const input: IntegrationCreateRequest = {
          name,
          provider: draft.provider,
          webhookUrl: url,
        };
        await api.integrations.create(input);
      }
      await invalidateIntegrations();
      setIsModalOpen(false);
      return true;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save integration');
      return false;
    }
  };

  const handleDelete = async (id: string): Promise<boolean> => {
    setError(null);
    try {
      await api.integrations.remove(id);
      await invalidateIntegrations();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete integration');
      return false;
    }
  };

  const handleToggle = async (item: Integration, enabled: boolean) => {
    try {
      await api.integrations.update(item.id, { enabled });
      await invalidateIntegrations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update integration');
    }
  };

  const integrationIds = integrations.map((item) => item.id);
  const allIntegrationsSelected = integrationIds.length > 0 && integrationIds.every((id) => integrationSelection.isSelected(id));

  const handleBulkToggle = async (enabled: boolean) => {
    const ids = Array.from(integrationSelection.selectedIds);
    if (ids.length === 0) return;
    setIsBulkWorking(true);
    setError(null);
    const results = await Promise.allSettled(
      ids.map((id) => api.integrations.update(id, { enabled })),
    );
    const failed = ids.filter((_, index) => results[index]?.status === 'rejected');
    await invalidateIntegrations();
    if (failed.length > 0) {
      integrationSelection.setSelectedIds(new Set(failed));
      setError(`Failed to update ${failed.length} of ${ids.length} integrations`);
    } else {
      integrationSelection.clear();
    }
    setIsBulkWorking(false);
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(integrationSelection.selectedIds);
    if (ids.length === 0) return;
    setIsBulkWorking(true);
    setError(null);
    const results = await Promise.allSettled(
      ids.map((id) => api.integrations.remove(id)),
    );
    const failed = ids.filter((_, index) => results[index]?.status === 'rejected');
    await invalidateIntegrations();
    if (failed.length > 0) {
      integrationSelection.setSelectedIds(new Set(failed));
      setError(`Failed to delete ${failed.length} of ${ids.length} integrations`);
    } else {
      integrationSelection.clear();
    }
    setIsBulkDeleteOpen(false);
    setIsBulkWorking(false);
  };

  const handleTest = async (item: Integration) => {
    setTestingId(item.id);
    setTestResult((prev) => ({ ...prev, [item.id]: 'Sending test…' }));
    try {
      const result = await api.integrations.test(item.id);
      if (result.ok) {
        setTestResult((prev) => ({ ...prev, [item.id]: `Success${result.status ? ` (${result.status})` : ''}` }));
      } else {
        setTestResult((prev) => ({ ...prev, [item.id]: result.error ? `Error: ${result.error}` : `Failed${result.status ? ` (${result.status})` : ''}` }));
      }
      if (item.provider === 'sms') {
        await queryClient.invalidateQueries({ queryKey: ['integrations', 'sms-usage'] });
      }
    } catch (err) {
      setTestResult((prev) => ({
        ...prev,
        [item.id]: err instanceof Error ? `Error: ${err.message}` : 'Error sending test',
      }));
    } finally {
      setTestingId(null);
    }
  };

  const isSaveDisabled = !draft.name.trim() || (
    draft.provider === 'sms' ? !draft.phoneNumber.trim() : !draft.webhookUrl.trim()
  );

  if (isLoading) return <div aria-busy="true" aria-label="Loading integrations"><SkeletonRows count={3} height={68} /></div>;

  return (
    <div className="integrations-panel">
      <div className="integrations-panel__header">
        <h3 className="integrations-panel__title">Integrations</h3>
        {isManager && (
          <Button variant="secondary" onClick={openCreate}>
            <IconPlus size={16} />
            Add integration
          </Button>
        )}
      </div>

      {smsUsage && smsUsage.limit > 0 && (
        <div className="integrations-panel__sms-quota">
          <div className="integrations-panel__sms-quota-row">
            <span className="integrations-panel__sms-quota-label">
              <IconDeviceMobile size={14} strokeWidth={1.6} />
              SMS alerts: {smsUsage.used} / {smsUsage.limit} this month
            </span>
            <span className="integrations-panel__sms-quota-meta">
              {smsUsage.usedNumbers} / {smsUsage.maxNumbers} numbers · Resets {formatUtcResetDate(smsUsage.periodEnd)} (UTC)
            </span>
          </div>
          <div className="integrations-panel__sms-bar" aria-hidden="true">
            <div
              className={`integrations-panel__sms-bar-fill${smsLimitReached ? ' integrations-panel__sms-bar-fill--limit' : ''}`}
              style={{ width: `${smsProgressPct}%` }}
            />
          </div>
          {smsLimitReached && (
            <p className="integrations-panel__sms-quota-warning" role="status">
              Monthly SMS limit reached. Alerts and verification codes resume next month (UTC).
            </p>
          )}
        </div>
      )}

      {error && <p className="integrations-panel__error" role="alert">{error}</p>}

      {integrations.length === 0 ? (
        <p className="integrations-panel__empty">No integrations yet.</p>
      ) : (
        <>
          {isManager && (
            <BulkActionBar
              selectedCount={integrationSelection.count}
              totalCount={integrations.length}
              allSelected={allIntegrationsSelected}
              onToggleAll={() => integrationSelection.toggleAll(integrationIds)}
              onClear={integrationSelection.clear}
              disabled={isBulkWorking}
            >
              <Button variant="secondary" onClick={() => void handleBulkToggle(true)} disabled={isBulkWorking}>
                Enable
              </Button>
              <Button variant="secondary" onClick={() => void handleBulkToggle(false)} disabled={isBulkWorking}>
                Disable
              </Button>
              <Button variant="danger" onClick={() => setIsBulkDeleteOpen(true)} disabled={isBulkWorking}>
                <IconTrash size={14} /> Delete
              </Button>
            </BulkActionBar>
          )}
          <div className="integrations-panel__list">
            {integrations.map((item) => {
              const isSms = item.provider === 'sms';
              const isUnverifiedSms = isSms && !item.smsVerified;
              return (
                <div
                  key={item.id}
                  className={`integrations-panel__card${integrationSelection.isSelected(item.id) ? ' integrations-panel__card--selected' : ''}`}
                >
                  <div className="integrations-panel__card-header">
                    {isManager && (
                      <Checkbox
                        checked={integrationSelection.isSelected(item.id)}
                        onChange={() => integrationSelection.toggle(item.id)}
                        aria-label={`Select ${item.name}`}
                      />
                    )}
                    <div className="integrations-panel__card-meta">
                      <div className="integrations-panel__name-row">
                        <span className="integrations-panel__name">{item.name}</span>
                        {isSms && (
                          <span
                            className={`integrations-panel__badge${item.smsVerified ? ' integrations-panel__badge--verified' : ''}`}
                          >
                            {item.smsVerified && <IconShieldCheck size={12} strokeWidth={1.8} />}
                            {item.smsVerified ? 'Verified' : 'Unverified'}
                          </span>
                        )}
                      </div>
                      <span className="integrations-panel__provider">
                        {providerIcon(item.provider)}{' '}
                        {isSms ? `SMS · ${formatAustralianMobile(item.phoneNumber)}` : item.provider}
                      </span>
                    </div>
                    <div className="integrations-panel__card-actions">
                      {isManager && isUnverifiedSms && (
                        <Button
                          variant="secondary"
                          className="integrations-panel__verify-btn"
                          onClick={() => openVerify(item)}
                        >
                          Verify
                        </Button>
                      )}
                      <Tooltip content={isManager ? 'Enabled' : 'Manager only'}>
                        <Checkbox
                          label=""
                          checked={item.enabled}
                          disabled={!isManager}
                          aria-label={`${item.name} enabled`}
                          title={isManager ? 'Enabled' : 'Manager only'}
                          onChange={(e) => void handleToggle(item, e.target.checked)}
                        />
                      </Tooltip>
                      <Tooltip content={isUnverifiedSms ? 'Verify number to send test' : 'Send test'}>
                        <button
                          type="button"
                          className="integrations-panel__icon-btn"
                          aria-label={`Send test for ${item.name}`}
                          disabled={testingId === item.id || isUnverifiedSms}
                          onClick={() => void handleTest(item)}
                        >
                          <IconSend size={14} strokeWidth={1.5} />
                        </button>
                      </Tooltip>
                      {isManager && (
                        <>
                          <Tooltip content="Edit integration">
                            <button
                              type="button"
                              className="integrations-panel__icon-btn"
                              aria-label={`Edit ${item.name}`}
                              onClick={() => openEdit(item)}
                            >
                              <IconEdit size={14} strokeWidth={1.5} />
                            </button>
                          </Tooltip>
                          <Tooltip content="Delete integration">
                            <button
                              type="button"
                              className="integrations-panel__icon-btn integrations-panel__icon-btn--danger"
                              aria-label={`Delete ${item.name}`}
                              onClick={() => setDeleteTarget(item.id)}
                            >
                              <IconTrash size={14} strokeWidth={1.5} />
                            </button>
                          </Tooltip>
                        </>
                      )}
                    </div>
                  </div>
                  {testResult[item.id] && (
                    <p className="integrations-panel__test-result" role="status">{testResult[item.id]}</p>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      <ConfirmDialog
        isOpen={isBulkDeleteOpen}
        onCancel={() => setIsBulkDeleteOpen(false)}
        onConfirm={() => void handleBulkDelete()}
        title={`Delete ${integrationSelection.count} integration${integrationSelection.count === 1 ? '' : 's'}?`}
        confirmText={isBulkWorking ? 'Deleting...' : 'Delete'}
        cancelText="Cancel"
        isDangerous
      >
        <p>Selected integrations will stop receiving alerts.</p>
      </ConfirmDialog>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onConfirm={handleSave}
        title={editing ? 'Edit integration' : 'Add integration'}
        confirmText={editing ? 'Save' : 'Add'}
        cancelText="Close"
        confirmDisabled={isSaveDisabled}
      >
        <div className="integrations-panel__form">
          <Input
            label="Name"
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            fullWidth
          />
          <Select
            label="Provider"
            value={draft.provider}
            onChange={(e) => setDraft((d) => ({ ...d, provider: e.target.value as IntegrationProvider }))}
            options={providerOptions}
            disabled={editing !== null}
            fullWidth
          />
          {draft.provider === 'sms' ? (
            <>
              <Input
                label="Australian mobile number"
                placeholder="0412 345 678"
                value={draft.phoneNumber}
                onChange={(e) => setDraft((d) => ({ ...d, phoneNumber: e.target.value }))}
                fullWidth
              />
              <p className="integrations-panel__hint">
                {editing
                  ? 'Changing this number resets its verification status.'
                  : 'After saving, click Verify on the card to send a 6-digit code. Verification codes count toward your monthly SMS limit.'}
              </p>
            </>
          ) : (
            <Input
              label="Webhook URL"
              value={draft.webhookUrl}
              onChange={(e) => setDraft((d) => ({ ...d, webhookUrl: e.target.value }))}
              fullWidth
            />
          )}
          {formError && <p className="integrations-panel__error" role="alert">{formError}</p>}
        </div>
      </Modal>

      <Modal
        isOpen={verifyTarget !== null}
        onClose={closeVerify}
        onConfirm={handleVerifyConfirm}
        title="Verify SMS number"
        confirmText="Confirm"
        cancelText="Close"
        confirmDisabled={verifyCode.trim().length !== 6}
      >
        <div className="integrations-panel__form">
          <div className="integrations-panel__verify-row">
            <p className="integrations-panel__hint">
              Number: <strong>{formatAustralianMobile(verifyTarget?.phoneNumber)}</strong>
            </p>
            <Button
              variant="secondary"
              disabled={isSendingCode || resendCooldown > 0 || smsLimitReached}
              onClick={() => void handleSendCode()}
            >
              {isSendingCode
                ? 'Sending…'
                : resendCooldown > 0
                  ? `Resend in ${resendCooldown}s`
                  : 'Send code'}
            </Button>
          </div>
          <p className="integrations-panel__hint">
            Verification codes count toward your team&apos;s monthly SMS limit.
          </p>
          <Input
            label="6-digit verification code"
            placeholder="123456"
            inputMode="numeric"
            maxLength={6}
            value={verifyCode}
            onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            fullWidth
          />
          {verifyStatus && <p className="integrations-panel__verify-status" role="status">{verifyStatus}</p>}
          {verifyError && <p className="integrations-panel__error" role="alert">{verifyError}</p>}
        </div>
      </Modal>

      <Modal
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return false;
          return handleDelete(deleteTarget).then((deleted) => {
            if (deleted) setDeleteTarget(null);
            return deleted;
          });
        }}
        title="Delete integration?"
        confirmText="Delete"
        cancelText="Cancel"
        isDangerous
      >
        <>
          <p>This integration will stop sending notifications and cannot be recovered.</p>
          {effectiveError && <p className="integrations-panel__error" role="alert">{effectiveError}</p>}
        </>
      </Modal>
    </div>
  );
}
