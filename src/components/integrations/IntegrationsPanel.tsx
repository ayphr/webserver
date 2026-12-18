import { SkeletonRows } from '../common/Skeleton';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { BulkActionBar, Button, Checkbox, ConfirmDialog, Input, Modal, Select, Tooltip, useBulkSelection } from '../common';
import { IconPlugConnected, IconBrandDiscord, IconBrandSlack, IconPlus, IconTrash, IconEdit, IconSend } from '@tabler/icons-react';
import type { Integration, IntegrationProvider, IntegrationCreateRequest, IntegrationUpdateRequest } from '@common';
import './IntegrationsPanel.css';

const PROVIDER_OPTIONS = [
  { value: 'discord', label: 'Discord' },
  { value: 'slack', label: 'Slack' },
  { value: 'webhook', label: 'Custom webhook' },
];

type Draft = {
  name: string;
  provider: IntegrationProvider;
  webhookUrl: string;
};

const emptyDraft: Draft = {
  name: '',
  provider: 'discord',
  webhookUrl: '',
};

function providerIcon(provider: IntegrationProvider) {
  switch (provider) {
    case 'discord':
      return <IconBrandDiscord size={18} />;
    case 'slack':
      return <IconBrandSlack size={18} />;
    default:
      return <IconPlugConnected size={18} />;
  }
}

export function IntegrationsPanel({ isManager = false }: { isManager?: boolean }) {
  const queryClient = useQueryClient();
  const integrationsQuery = useQuery({ queryKey: ['integrations', 'mine'], queryFn: () => api.integrations.listMine() });
  const integrations = integrationsQuery.data ?? [];
  const isLoading = !integrationsQuery.data && integrationsQuery.isPending;
  const queryError = integrationsQuery.error instanceof Error ? integrationsQuery.error.message : integrationsQuery.error ? 'Failed to load integrations' : null;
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

  const refresh = async () => {
    setError(null);
    await queryClient.invalidateQueries({ queryKey: ['integrations', 'mine'] });
  };
  void refresh;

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
      webhookUrl: item.webhookUrl,
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSave = async (): Promise<boolean> => {
    const name = draft.name.trim();
    const url = draft.webhookUrl.trim();
    setFormError(null);
    if (!name) {
      setFormError('Name is required');
      return false;
    }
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
        await queryClient.invalidateQueries({ queryKey: ['integrations', 'mine'] });
      } else {
        const input: IntegrationCreateRequest = {
          name,
          provider: draft.provider,
          webhookUrl: url,
        };
        await api.integrations.create(input);
        await queryClient.invalidateQueries({ queryKey: ['integrations', 'mine'] });
      }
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
      await queryClient.invalidateQueries({ queryKey: ['integrations', 'mine'] });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete integration');
      return false;
    }
  };

  const handleToggle = async (item: Integration, enabled: boolean) => {
    try {
      await api.integrations.update(item.id, { enabled });
      await queryClient.invalidateQueries({ queryKey: ['integrations', 'mine'] });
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
    await queryClient.invalidateQueries({ queryKey: ['integrations', 'mine'] });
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
    await queryClient.invalidateQueries({ queryKey: ['integrations', 'mine'] });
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
    } catch (err) {
      setTestResult((prev) => ({
        ...prev,
        [item.id]: err instanceof Error ? `Error: ${err.message}` : 'Error sending test',
      }));
    } finally {
      setTestingId(null);
    }
  };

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
            {integrations.map((item) => (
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
                    <span className="integrations-panel__name">{item.name}</span>
                    <span className="integrations-panel__provider">
                      {providerIcon(item.provider)} {item.provider}
                    </span>
                  </div>
                <div className="integrations-panel__card-actions">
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
                  <Tooltip content="Send test">
                    <button
                      type="button"
                      className="integrations-panel__icon-btn"
                      aria-label={`Send test for ${item.name}`}
                      disabled={testingId === item.id}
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
          ))}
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
        <p>Selected webhook integrations will stop receiving alerts.</p>
      </ConfirmDialog>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onConfirm={handleSave}
        title={editing ? 'Edit integration' : 'Add integration'}
        confirmText={editing ? 'Save' : 'Add'}
        cancelText="Close"
        confirmDisabled={!draft.name.trim() || !draft.webhookUrl.trim()}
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
            options={PROVIDER_OPTIONS}
            fullWidth
          />
          <Input
            label="Webhook URL"
            value={draft.webhookUrl}
            onChange={(e) => setDraft((d) => ({ ...d, webhookUrl: e.target.value }))}
            fullWidth
          />
          {formError && <p className="integrations-panel__error" role="alert">{formError}</p>}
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
