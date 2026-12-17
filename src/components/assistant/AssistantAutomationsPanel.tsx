import { SkeletonRows } from '../common/Skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconChevronRight, IconPencil, IconPlayerPause, IconPlayerPlay, IconTrash } from '@tabler/icons-react';
import {
  ASSISTANT_AUTOMATION_DELIVERIES,
  ASSISTANT_AUTOMATION_INTERVALS,
  type AssistantAutomation,
  type AssistantAutomationDelivery,
  type AssistantAutomationInterval,
} from '@common';
import { api } from '../../lib/api';
import { Button, ConfirmDialog, Modal } from '../common';
import './AssistantAutomationsPanel.css';

const INTERVAL_LABELS: Record<AssistantAutomationInterval, string> = {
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

type AutomationForm = {
  title: string;
  prompt: string;
  intervalMinutes: AssistantAutomationInterval;
  delivery: AssistantAutomationDelivery;
};

type FormTarget = { kind: 'create' } | { kind: 'edit'; automation: AssistantAutomation } | null;

function automationError(error: unknown, action: 'save' | 'run'): string {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('verified account email')) {
    return 'Verify your account email in Profile, or choose Push delivery.';
  }
  if (message.includes('emails are disabled in your preferences')) {
    return 'Email notifications are off. Enable them in Settings → Notifications, or choose Push.';
  }
  if (message.includes('Email delivery is not configured')) {
    return 'Email delivery is temporarily unavailable. Choose Push or try again later.';
  }
  if (message.includes('Daily assistant email limit')) {
    return 'You have reached today’s 3-email limit. Choose Push or try again tomorrow.';
  }
  if (message.includes('Automation limit reached')) {
    return 'You have reached the 20-automation limit. Delete one before creating another.';
  }
  if (message.includes('already running')) {
    return 'This automation is already running. Its status will update here.';
  }
  if (message.includes('Not enough credits')) {
    return 'There are not enough assistant credits for this run. Add credits and try again.';
  }
  return action === 'save'
    ? 'We could not save this automation. Check the details and try again.'
    : 'We could not start this automation. Try again shortly.';
}

const EMPTY_FORM: AutomationForm = {
  title: '',
  prompt: '',
  intervalMinutes: 1_440,
  delivery: 'push',
};

export function AssistantAutomationsPanel({
  onNewChat,
  onOpenNotificationSettings,
  onOpenProfile,
}: {
  onNewChat: () => void;
  onOpenNotificationSettings: () => void;
  onOpenProfile: () => void;
}) {
  const [automations, setAutomations] = useState<AssistantAutomation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssistantAutomation | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formTarget, setFormTarget] = useState<FormTarget>(null);
  const [form, setForm] = useState<AutomationForm>(EMPTY_FORM);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const requestInFlight = useRef(false);

  const loadAutomations = useCallback(async (showLoading = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    if (showLoading) setIsLoading(true);
    try {
      const result = await api.assistant.getAutomations();
      setAutomations(result.automations);
      setError(null);
    } catch {
      setError('We could not load your automations. Check your connection and try again.');
    } finally {
      requestInFlight.current = false;
      if (showLoading) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAutomations(true);
    const timer = window.setInterval(() => void loadAutomations(), 15_000);
    return () => window.clearInterval(timer);
  }, [loadAutomations]);

  const openCreateForm = () => {
    setForm(EMPTY_FORM);
    setStatusMessage(null);
    setFormTarget({ kind: 'create' });
  };

  const openEditForm = (automation: AssistantAutomation) => {
    setForm({
      title: automation.title,
      prompt: automation.prompt,
      intervalMinutes: automation.intervalMinutes,
      delivery: automation.delivery,
    });
    setStatusMessage(null);
    setFormTarget({ kind: 'edit', automation });
  };

  const saveAutomation = async () => {
    if (!formTarget) return;
    try {
      if (formTarget.kind === 'create') {
        const created = await api.assistant.createAutomation({
          ...form,
          title: form.title.trim() || undefined,
          prompt: form.prompt.trim(),
        });
        setAutomations((current) => [created, ...current]);
        setStatusMessage('Automation created.');
      } else {
        const updated = await api.assistant.updateAutomation(formTarget.automation.id, {
          ...form,
          title: form.title.trim(),
          prompt: form.prompt.trim(),
        });
        setAutomations((current) => current.map((item) => item.id === updated.id ? updated : item));
        setStatusMessage('Automation updated.');
      }
      setFormTarget(null);
      void loadAutomations();
    } catch (err) {
      throw new Error(automationError(err, 'save'), { cause: err });
    }
  };

  const toggleAutomation = async (automation: AssistantAutomation) => {
    setBusyId(automation.id);
    setError(null);
    try {
      const updated = await api.assistant.updateAutomation(automation.id, { enabled: !automation.enabled });
      setAutomations((current) => current.map((item) => item.id === updated.id ? updated : item));
      setStatusMessage(updated.enabled ? 'Automation resumed.' : 'Automation paused.');
    } catch (err) {
      setError(automationError(err, 'save'));
    } finally {
      setBusyId(null);
    }
  };

  const runAutomationNow = async (automation: AssistantAutomation) => {
    setBusyId(automation.id);
    setError(null);
    setStatusMessage(null);
    try {
      await api.assistant.runAutomationNow(automation.id);
      setAutomations((current) => current.map((item) =>
        item.id === automation.id
          ? { ...item, lastRunStatus: 'running', lastRunSummary: undefined, lastRunError: undefined }
          : item,
      ));
      setStatusMessage(`“${automation.title}” is running. We’ll show the result here.`);
      void loadAutomations();
    } catch (err) {
      setError(automationError(err, 'run'));
      void loadAutomations();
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
      setStatusMessage('Automation deleted.');
    } catch (err) {
      setError(automationError(err, 'save'));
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
          <div className="assistant-automations__header-actions">
            <Button type="button" onClick={openCreateForm} disabled={automations.length >= 20}>
              Create automation
            </Button>
          </div>
        </header>

        {error && (
          <div className="assistant-automations__error" role="alert">
            <span>{error}</span>
            {error.includes('Settings → Notifications') && (
              <button type="button" onClick={onOpenNotificationSettings}>
                Open notification settings
              </button>
            )}
          </div>
        )}
        {statusMessage && <div className="assistant-automations__notice" role="status">{statusMessage}</div>}
        {automations.length >= 20 && (
          <p className="assistant-automations__limit">
            You have 20 automations. Delete one before creating another.
          </p>
        )}
        {isLoading ? (
          <div aria-busy="true" aria-label="Loading automations"><SkeletonRows count={3} height={88} /></div>
        ) : automations.length === 0 ? (
          <div className="assistant-automations__empty">
            <p>No automations yet.</p>
            <Button type="button" variant="secondary" onClick={onNewChat}>
              Ask Iris to create your first task
            </Button>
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
                      disabled={busyId === automation.id || automation.lastRunStatus === 'running'}
                      onClick={() => void runAutomationNow(automation)}
                      aria-label={`Run ${automation.title} now`}
                      title="Run now"
                    >
                      <IconPlayerPlay aria-hidden="true" size={16} />
                    </button>
                    <button
                      type="button"
                      className="assistant-automations__action"
                      disabled={busyId === automation.id}
                      onClick={() => openEditForm(automation)}
                      aria-label={`Edit ${automation.title}`}
                      title="Edit"
                    >
                      <IconPencil aria-hidden="true" size={16} />
                    </button>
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
                    {automation.lastRunStatus === 'error'
                      ? ` · Failed${automation.lastRunError ? `: ${automationError(new Error(automation.lastRunError), 'run')}` : ''}`
                      : ''}
                  </span>
                </div>
                {automation.lastRunSummary && (
                  <p className="assistant-automations__summary">{automation.lastRunSummary}</p>
                )}
                {automation.runs.length > 0 && (
                  <details className="assistant-automations__history">
                    <summary>
                      <IconChevronRight
                        size={13}
                        strokeWidth={2}
                        aria-hidden="true"
                        className="assistant-automations__history-chevron"
                      />
                      <span>
                        Recent runs ({Math.min(automation.runs.length, 5)}
                        {automation.runs.length > 5 ? ` of ${automation.runs.length}` : ''})
                      </span>
                    </summary>
                    <ol>
                      {[...automation.runs].reverse().slice(0, 5).map((run) => (
                        <li key={run.id}>
                          <span>{new Date(run.finishedAt).toLocaleString()} · {run.status === 'success' ? 'Completed' : 'Failed'}</span>
                          {run.summary && <p>{run.summary}</p>}
                          {run.error && (
                            <p className="assistant-automations__run-error">
                              {automationError(new Error(run.error), 'run')}
                            </p>
                          )}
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
      <Modal
        isOpen={Boolean(formTarget)}
        onClose={() => setFormTarget(null)}
        onConfirm={saveAutomation}
        title={formTarget?.kind === 'edit' ? 'Edit automation' : 'Create automation'}
        confirmText={formTarget?.kind === 'edit' ? 'Save changes' : 'Create automation'}
        confirmDisabled={form.prompt.trim().length === 0}
        size="md"
      >
        <div className="assistant-automations__form">
          <label>
            <span>Name (optional)</span>
            <input
              type="text"
              maxLength={100}
              value={form.title}
              onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
              placeholder="Daily device summary"
            />
          </label>
          <label>
            <span>What should Iris do?</span>
            <textarea
              required
              maxLength={2_000}
              rows={5}
              value={form.prompt}
              onChange={(event) => setForm((current) => ({ ...current, prompt: event.target.value }))}
              placeholder="Check for new device issues and summarize anything that needs attention."
            />
          </label>
          <p className="assistant-automations__delivery-hint">
            Scheduled tasks can review app data but cannot make changes. Each run uses assistant credits.
          </p>
          <label>
            <span>Run frequency</span>
            <select
              value={form.intervalMinutes}
              onChange={(event) => setForm((current) => ({
                ...current,
                intervalMinutes: Number(event.target.value) as AssistantAutomationInterval,
              }))}
            >
              {ASSISTANT_AUTOMATION_INTERVALS.map((interval) => (
                <option key={interval} value={interval}>{INTERVAL_LABELS[interval]}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Send results by</span>
            <select
              value={form.delivery}
              onChange={(event) => setForm((current) => ({
                ...current,
                delivery: event.target.value as AssistantAutomationDelivery,
              }))}
            >
              {ASSISTANT_AUTOMATION_DELIVERIES.map((delivery) => (
                <option key={delivery} value={delivery}>{deliveryLabel(delivery)}</option>
              ))}
            </select>
          </label>
          <p className="assistant-automations__delivery-hint">
            Email requires a verified address and enabled email notifications, and is limited to 3 messages per day.{' '}
            <button type="button" onClick={() => {
              setFormTarget(null);
              onOpenNotificationSettings();
            }}>
              Notification settings
            </button>{' '}
            <button type="button" onClick={() => {
              setFormTarget(null);
              onOpenProfile();
            }}>
              Profile
            </button>
          </p>
        </div>
      </Modal>
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete automation?"
        confirmText={busyId ? 'Deleting…' : 'Delete'}
        isDangerous
        onConfirm={() => void deleteAutomation()}
        onCancel={() => !busyId && setDeleteTarget(null)}
      >
        This removes the task and prevents future scheduled runs. A run already in progress may still finish.
      </ConfirmDialog>
    </div>
  );
}
