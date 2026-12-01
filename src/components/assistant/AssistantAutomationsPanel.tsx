import { useCallback, useEffect, useState } from 'react';
import { IconPlayerPause, IconPlayerPlay, IconTrash } from '@tabler/icons-react';
import type { AssistantAutomation } from '@common';
import { api } from '../../lib/api';
import { ConfirmDialog } from '../common';
import './AssistantAutomationsPanel.css';

const INTERVAL_LABELS: Record<AssistantAutomation['intervalMinutes'], string> = {
  60: 'Every hour',
  360: 'Every 6 hours',
  720: 'Every 12 hours',
  1_440: 'Daily',
  10_080: 'Weekly',
};

function formatRunDate(value?: number): string {
  return value ? new Date(value).toLocaleString() : 'Not run yet';
}

function deliveryLabel(delivery: AssistantAutomation['delivery']): string {
  if (delivery === 'both') return 'Push and email';
  return delivery === 'email' ? 'Email' : 'Push';
}

export function AssistantAutomationsPanel() {
  const [automations, setAutomations] = useState<AssistantAutomation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssistantAutomation | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAutomations = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await api.assistant.getAutomations();
      setAutomations(result.automations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load automations');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAutomations();
  }, [loadAutomations]);

  const toggleAutomation = async (automation: AssistantAutomation) => {
    setBusyId(automation.id);
    setError(null);
    try {
      const updated = await api.assistant.updateAutomation(automation.id, { enabled: !automation.enabled });
      setAutomations((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update automation');
    } finally {
      setBusyId(null);
    }
  };

  const deleteAutomation = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setError(null);
    try {
      await api.assistant.deleteAutomation(deleteTarget.id);
      setAutomations((current) => current.filter((item) => item.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete automation');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="assistant-automations">
      <div className="assistant-automations__inner">
        <header className="assistant-automations__header">
          <div>
            <h2 className="assistant-automations__title">Automations</h2>
            <p className="assistant-automations__description">
              Scheduled tasks run in the background and send results to you.
            </p>
          </div>
          <button type="button" className="assistant-automations__refresh" onClick={() => void loadAutomations()}>
            Refresh
          </button>
        </header>

        {error && <div className="assistant-automations__error" role="alert">{error}</div>}
        {isLoading ? (
          <div className="assistant-automations__state" role="status">Loading automations…</div>
        ) : automations.length === 0 ? (
          <div className="assistant-automations__state">
            No automations yet. Ask Iris to create a scheduled task from a chat.
          </div>
        ) : (
          <ul className="assistant-automations__list">
            {automations.map((automation) => (
              <li key={automation.id} className="assistant-automations__item">
                <div className="assistant-automations__item-header">
                  <div className="assistant-automations__item-title">
                    <h3>{automation.title}</h3>
                    <span className={`assistant-automations__status${automation.enabled ? ' assistant-automations__status--enabled' : ''}`}>
                      {automation.enabled ? 'Enabled' : 'Paused'}
                    </span>
                  </div>
                  <div className="assistant-automations__actions">
                    <button
                      type="button"
                      className="assistant-automations__action"
                      disabled={busyId === automation.id}
                      onClick={() => void toggleAutomation(automation)}
                      aria-label={automation.enabled ? 'Pause automation' : 'Resume automation'}
                    >
                      {automation.enabled
                        ? <IconPlayerPause aria-hidden="true" size={16} />
                        : <IconPlayerPlay aria-hidden="true" size={16} />}
                    </button>
                    <button
                      type="button"
                      className="assistant-automations__action assistant-automations__action--danger"
                      disabled={busyId === automation.id}
                      onClick={() => setDeleteTarget(automation)}
                      aria-label="Delete automation"
                    >
                      <IconTrash aria-hidden="true" size={16} />
                    </button>
                  </div>
                </div>
                <p className="assistant-automations__prompt">{automation.prompt}</p>
                <div className="assistant-automations__meta">
                  <span>{INTERVAL_LABELS[automation.intervalMinutes]}</span>
                  <span>{deliveryLabel(automation.delivery)}</span>
                  <span>Next run: {automation.enabled ? formatRunDate(automation.nextRunAt) : 'Paused'}</span>
                  <span>
                    Last run: {formatRunDate(automation.lastRunAt)}
                    {automation.lastRunStatus === 'success' ? ' · Completed' : ''}
                    {automation.lastRunStatus === 'running' ? ' · Running' : ''}
                    {automation.lastRunStatus === 'error' ? ` · Failed${automation.lastRunError ? `: ${automation.lastRunError}` : ''}` : ''}
                  </span>
                </div>
                {automation.lastRunSummary && (
                  <p className="assistant-automations__summary">{automation.lastRunSummary}</p>
                )}
                {automation.runs.length > 0 && (
                  <details className="assistant-automations__history">
                    <summary>Recent runs ({automation.runs.length})</summary>
                    <ol>
                      {[...automation.runs].reverse().slice(0, 5).map((run) => (
                        <li key={run.id}>
                          <span>{new Date(run.finishedAt).toLocaleString()} · {run.status === 'success' ? 'Completed' : 'Failed'}</span>
                          {run.summary && <p>{run.summary}</p>}
                          {run.error && <p className="assistant-automations__run-error">{run.error}</p>}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete automation?"
        confirmText={busyId ? 'Deleting…' : 'Delete'}
        isDangerous
        onConfirm={() => void deleteAutomation()}
        onCancel={() => !busyId && setDeleteTarget(null)}
      >
        Iris will stop running this task.
      </ConfirmDialog>
    </div>
  );
}
