import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IconCalendarTime,
  IconCpu,
  IconEdit,
  IconFileTypePdf,
  IconPlayerPause,
  IconPlayerPlay,
  IconSend,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react';
import {
  REPORT_SECTION_LABELS,
  type AutomatedReport,
  type CreateAutomatedReportInput,
  type Device,
  type TeamMember,
} from '@common';
import { api } from '../../lib/api';
import { Button, ConfirmDialog, SkeletonRows, Tooltip } from '../common';
import { ReportModal } from './ReportModal';

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function formatSchedule(report: AutomatedReport): string {
  const { frequency, hour, minute, dayOfWeek, dayOfMonth, timezone } = report.schedule;
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  if (frequency === 'daily') return `Daily at ${hhmm} (${timezone})`;
  if (frequency === 'weekly') return `Weekly on ${WEEKDAY_SHORT[dayOfWeek ?? 1]} at ${hhmm} (${timezone})`;
  return `Monthly on day ${dayOfMonth ?? 1} at ${hhmm} (${timezone})`;
}

function formatDate(ts?: number): string {
  if (!ts) return 'Never';
  return new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ReportsTab({
  isTeamMember,
  isTeamManager,
  canUseAutomatedReports,
  devices,
  onNavigateCredits,
  createModalOpen,
  onCloseCreateModal,
}: {
  isTeamMember: boolean;
  isTeamManager: boolean;
  canUseAutomatedReports: boolean;
  devices: Device[];
  onNavigateCredits: () => void;
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
}) {
  const queryClient = useQueryClient();

  const reportsQuery = useQuery({
    queryKey: ['reports', 'mine'],
    queryFn: () => api.reports.list(),
    enabled: isTeamMember && canUseAutomatedReports,
  });

  const membersQuery = useQuery({
    queryKey: ['team', 'members'],
    queryFn: () => api.teams.listMembers(),
    enabled: isTeamMember && canUseAutomatedReports,
  });

  const reports = useMemo(() => reportsQuery.data?.reports ?? [], [reportsQuery.data]);
  const maxReports = reportsQuery.data?.maxReports ?? 0;
  const members: TeamMember[] = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const memberByUuid = useMemo(() => new Map(members.map((m) => [m.uuid, m])), [members]);
  const deviceBySerial = useMemo(() => new Map(devices.map((d) => [d.serial, d])), [devices]);

  const [editing, setEditing] = useState<AutomatedReport | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AutomatedReport | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [error, setError] = useState<string | null>(null);

  if (!isTeamMember || !canUseAutomatedReports) {
    return (
      <div className="automations-panel__empty">
        <p>Automated PDF reports are available on Pro (up to 3 schedules) and Business (up to 10 schedules) plans.</p>
        <Button variant="primary" onClick={onNavigateCredits}>
          View plans
        </Button>
      </div>
    );
  }

  const handleSave = async (payload: CreateAutomatedReportInput, editingId?: string) => {
    setError(null);
    if (editingId) {
      await api.reports.update(editingId, payload);
    } else {
      await api.reports.create(payload);
    }
    await queryClient.invalidateQueries({ queryKey: ['reports', 'mine'] });
  };

  const handleToggleEnabled = async (report: AutomatedReport) => {
    setBusyKey(`toggle-${report.id}`);
    setError(null);
    try {
      await api.reports.update(report.id, { enabled: !report.enabled });
      await queryClient.invalidateQueries({ queryKey: ['reports', 'mine'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update report.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendNow = async (report: AutomatedReport) => {
    setBusyKey(`send-${report.id}`);
    try {
      await api.reports.sendNow(report.id);
      setInlineNotice((prev) => ({
        ...prev,
        [report.id]: { ok: true, text: 'Report generation started — PDFs will be emailed shortly.' },
      }));
      await queryClient.invalidateQueries({ queryKey: ['reports', 'mine'] });
    } catch (err) {
      setInlineNotice((prev) => ({
        ...prev,
        [report.id]: { ok: false, text: err instanceof Error ? err.message : 'Failed to start report.' },
      }));
    } finally {
      setBusyKey(null);
    }
  };

  const handlePreview = async (report: AutomatedReport) => {
    setBusyKey(`preview-${report.id}`);
    try {
      const blob = await api.reports.fetchPreviewBlob(report.id);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setInlineNotice((prev) => ({
        ...prev,
        [report.id]: { ok: false, text: err instanceof Error ? err.message : 'Preview failed.' },
      }));
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyKey('delete');
    setError(null);
    try {
      await api.reports.remove(deleteTarget.id);
      await queryClient.invalidateQueries({ queryKey: ['reports', 'mine'] });
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete report.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <>
      {error && (
        <p className="automations-panel__error" role="alert">
          {error}
        </p>
      )}

      {maxReports > 0 && (
        <div className="automations-panel__toolbar">
          <span className="automations-panel__retention-note">
            {reports.length} of {maxReports} report schedules used
          </span>
          {!isTeamManager && (
            <span className="automations-panel__retention-note">
              Read-only · Only team managers can modify schedules
            </span>
          )}
        </div>
      )}

      {reportsQuery.isPending && !reportsQuery.data ? (
        <SkeletonRows count={2} height={116} />
      ) : reports.length === 0 ? (
        <div className="automations-panel__empty">
          <p>No automated PDF reports configured yet.</p>
          {isTeamManager && (
            <p className="automations-panel__retention-note">
              Use &ldquo;New report&rdquo; to schedule recurring PDF digests for your team.
            </p>
          )}
        </div>
      ) : (
        <div className="automations-panel__list">
          {reports.map((report) => {
            const notice = inlineNotice[report.id];
            const isError = report.lastRunStatus === 'error';
            const scopeLabel =
              report.deviceSerials.length === 0
                ? 'All devices'
                : report.deviceSerials
                    .map((s) => deviceBySerial.get(s)?.name ?? `#${s}`)
                    .join(', ');
            const recipientNames = report.recipientMemberUuids
              .map((u) => memberByUuid.get(u)?.username ?? 'Former member')
              .join(', ');

            return (
              <article key={report.id} className="automations-panel__card">
                <div className="automations-panel__card-top">
                  <div className="automations-panel__card-title-group">
                    <span className="automations-panel__kind-icon">
                      <IconFileTypePdf size={15} strokeWidth={1.5} />
                    </span>
                    <span className="automations-panel__card-title">{report.name}</span>
                    {!report.enabled && (
                      <span className="automations-panel__pill">Paused</span>
                    )}
                    {report.lastRunStatus === 'running' && (
                      <span className="automations-panel__pill">Generating</span>
                    )}
                    {report.enabled && isError && (
                      <span className="automations-panel__pill automations-panel__pill--error">Last run failed</span>
                    )}
                  </div>

                  <div className="automations-panel__card-actions">
                    <Tooltip content="Preview PDF">
                      <button
                        type="button"
                        className="automations-panel__icon-btn"
                        aria-label={`Preview PDF for ${report.name}`}
                        disabled={busyKey === `preview-${report.id}`}
                        onClick={() => void handlePreview(report)}
                      >
                        <IconFileTypePdf size={14} strokeWidth={1.5} />
                      </button>
                    </Tooltip>
                    {isTeamManager && (
                      <>
                        <Tooltip content="Send now">
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={`Send ${report.name} now`}
                            disabled={busyKey === `send-${report.id}`}
                            onClick={() => void handleSendNow(report)}
                          >
                            <IconSend size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                        <Tooltip content={report.enabled ? 'Pause' : 'Resume'}>
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={report.enabled ? `Pause ${report.name}` : `Resume ${report.name}`}
                            disabled={busyKey === `toggle-${report.id}`}
                            onClick={() => void handleToggleEnabled(report)}
                          >
                            {report.enabled ? <IconPlayerPause size={14} strokeWidth={1.5} /> : <IconPlayerPlay size={14} strokeWidth={1.5} />}
                          </button>
                        </Tooltip>
                        <Tooltip content="Edit report">
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={`Edit ${report.name}`}
                            onClick={() => setEditing(report)}
                          >
                            <IconEdit size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                        <Tooltip content="Delete report">
                          <button
                            type="button"
                            className="automations-panel__icon-btn automations-panel__icon-btn--danger"
                            aria-label={`Delete ${report.name}`}
                            onClick={() => setDeleteTarget(report)}
                          >
                            <IconTrash size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                      </>
                    )}
                  </div>
                </div>

                <div className="automations-panel__conditions">
                  {report.sections.map((sec) => (
                    <span key={sec} className="automations-panel__cond-chip">
                      {REPORT_SECTION_LABELS[sec]}
                    </span>
                  ))}
                </div>

                <div className="automations-panel__card-foot">
                  <div className="automations-panel__channels">
                    <span className="automations-panel__channel-item">
                      <IconCalendarTime size={13} strokeWidth={1.5} />
                      <span>{formatSchedule(report)}</span>
                    </span>
                    <span className="automations-panel__channel-item">
                      <IconUsers size={13} strokeWidth={1.5} />
                      <span>{recipientNames || 'No recipients'}</span>
                    </span>
                    <span className="automations-panel__channel-item">
                      <IconCpu size={13} strokeWidth={1.5} />
                      <span>{scopeLabel}</span>
                    </span>
                  </div>

                  <div className="automations-panel__meta">
                    <span>Next: {report.enabled ? formatDate(report.nextRunAt) : 'Paused'}</span>
                    <span className={isError ? 'automations-panel__meta-error' : ''}>
                      Last: {formatDate(report.lastRunAt)}
                    </span>
                  </div>
                </div>

                {report.lastRunError && isError && (
                  <p className="automations-panel__inline-msg automations-panel__inline-msg--error">
                    {report.lastRunError}
                  </p>
                )}

                {notice && (
                  <p className={`automations-panel__inline-msg ${notice.ok ? '' : 'automations-panel__inline-msg--error'}`}>
                    {notice.text}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ReportModal
        isOpen={createModalOpen || Boolean(editing)}
        editing={editing}
        devices={devices}
        members={members}
        onClose={() => {
          setEditing(null);
          onCloseCreateModal();
        }}
        onSave={handleSave}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete automated report"
        confirmText="Delete"
        isDangerous
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
        confirmDisabled={busyKey === 'delete'}
      >
        {`Delete automated report "${deleteTarget?.name ?? ''}"?`}
      </ConfirmDialog>
    </>
  );
}
