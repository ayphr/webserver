import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IconArchive,
  IconArchiveOff,
  IconBell,
  IconBellOff,
  IconBolt,
  IconBrandDiscord,
  IconBrandSlack,
  IconEdit,
  IconFileTypePdf,
  IconGauge,
  IconHistory,
  IconMail,
  IconDeviceMobile,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlugConnected,
  IconPlus,
  IconSearch,
  IconSend,
  IconSparkles,
  IconTrash,
  IconWifiOff,
} from '@tabler/icons-react';
import {
  ACTIVITY_RETENTION_DAYS,
  ACTIVITY_RETENTION_MS,
  formatAlertCondition,
  type AssistantAutomation,
  type AssistantAutomationDelivery,
  type AssistantAutomationInterval,
  type Device,
  type DeviceAlert,
  type Integration,
} from '@common';
import { api } from '../../lib/api';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import type { AutomationsSection } from '../../lib/dashboardRoutes';
import { Button, ConfirmDialog, SkeletonRows, Tooltip } from '../common';
import { IntegrationsPanel } from '../integrations';
import { UnifiedRuleModal, type AlertDraft, type RuleModalTarget, type SaveAlertPayload } from './UnifiedRuleModal';
import { RuleDetailsModal } from './RuleDetailsModal';
import { ReportsTab } from './ReportsTab';
import './AutomationsPanel.css';

type FilterKind = 'all' | 'threshold' | 'iris' | 'firing' | 'paused';

function isAlertMuted(alert: DeviceAlert): boolean {
  return Boolean(alert.mutedUntil && new Date(alert.mutedUntil).getTime() > Date.now());
}

function formatIrisInterval(minutes: AssistantAutomationInterval): string {
  if (minutes === 60) return 'Hourly';
  if (minutes === 360) return 'Every 6h';
  if (minutes === 720) return 'Every 12h';
  if (minutes === 1440) return 'Daily';
  return 'Weekly';
}

function formatRelative(dateVal?: Date | number | string | null): string {
  if (!dateVal) return 'Never';
  const ms = typeof dateVal === 'number' ? dateVal : new Date(dateVal).getTime();
  if (!Number.isFinite(ms)) return 'Never';
  const diffMin = Math.round((Date.now() - ms) / 60_000);
  if (Math.abs(diffMin) < 1) return 'Just now';
  if (diffMin > 0) {
    if (diffMin < 60) return `${diffMin}m ago`;
    const h = Math.round(diffMin / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.round(h / 24)}d ago`;
  }
  const ahead = Math.abs(diffMin);
  if (ahead < 60) return `in ${ahead}m`;
  const h = Math.round(ahead / 60);
  return h < 24 ? `in ${h}h` : `in ${Math.round(h / 24)}d`;
}

function integrationIcon(provider: Integration['provider'], size = 13) {
  if (provider === 'discord') return <IconBrandDiscord size={size} strokeWidth={1.6} />;
  if (provider === 'slack') return <IconBrandSlack size={size} strokeWidth={1.6} />;
  return <IconPlugConnected size={size} strokeWidth={1.6} />;
}

function compactSql(query: string): string {
  return query.trim().replace(/\s+/g, ' ');
}

export function AutomationsPanel({
  activeTab,
  onTabChange,
  isTeamMember,
  isTeamManager,
  canUseAlertsAndWebhooks,
  canUseAutomatedReports,
  onNavigateCredits,
  initialAlertDraft = null,
  onConsumeAlertDraft,
}: {
  activeTab: AutomationsSection;
  onTabChange: (tab: AutomationsSection) => void;
  isTeamMember: boolean;
  isTeamManager: boolean;
  canUseAlertsAndWebhooks: boolean;
  canUseAutomatedReports: boolean;
  onNavigateCredits: () => void;
  initialAlertDraft?: AlertDraft | null;
  onConsumeAlertDraft?: () => void;
}) {
  const queryClient = useQueryClient();
  const devicesQuery = useDevicesMine();
  const devices: Device[] = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const deviceBySerial = useMemo(
    () => new Map(devices.map((d) => [d.serial, d])),
    [devices],
  );

  const integrationsQuery = useQuery({
    queryKey: ['integrations', 'mine'],
    queryFn: () => api.integrations.listMine(),
    enabled: isTeamMember && canUseAlertsAndWebhooks,
  });
  const integrations = useMemo(() => integrationsQuery.data ?? [], [integrationsQuery.data]);
  const integrationById = useMemo(
    () => new Map(integrations.map((i) => [i.id, i])),
    [integrations],
  );

  const irisQuery = useQuery({
    queryKey: ['assistant', 'automations'],
    queryFn: async () => (await api.assistant.getAutomations()).automations,
  });
  const irisAutomations: AssistantAutomation[] = useMemo(() => irisQuery.data ?? [], [irisQuery.data]);

  const deviceSerialsKey = devices.map((d) => d.serial).join(',');
  const alertsQuery = useQuery({
    queryKey: ['alerts', 'all', deviceSerialsKey],
    enabled: isTeamMember && canUseAlertsAndWebhooks && devices.length > 0,
    queryFn: async () => {
      const lists = await Promise.all(
        devices.map((d) => api.alerts.list(d.serial).catch(() => [] as DeviceAlert[])),
      );
      return lists.flat();
    },
  });
  const alerts: DeviceAlert[] = useMemo(() => alertsQuery.data ?? [], [alertsQuery.data]);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKind>('all');
  const [modalTarget, setModalTarget] = useState<RuleModalTarget>(null);
  const [reportsModalOpen, setReportsModalOpen] = useState(false);
  const [detailsAlert, setDetailsAlert] = useState<DeviceAlert | null>(null);
  const [activityView, setActivityView] = useState<'recent' | 'archived'>('recent');
  const [archivedIds, setArchivedIds] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem('ayphr:automations:archived-activity');
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    if (!initialAlertDraft) return;
    setModalTarget({ kind: 'create', draft: initialAlertDraft });
    onConsumeAlertDraft?.();
  }, [initialAlertDraft, onConsumeAlertDraft]);

  const updateArchivedIds = (updater: (prev: Set<string>) => Set<string>) => {
    setArchivedIds((prev) => {
      const next = updater(prev);
      try {
        window.localStorage.setItem('ayphr:automations:archived-activity', JSON.stringify([...next]));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };
  const [deleteTarget, setDeleteTarget] = useState<
    { kind: 'alert'; alert: DeviceAlert } | { kind: 'iris'; automation: AssistantAutomation } | null
  >(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [error, setError] = useState<string | null>(null);

  const totalRulesCount = alerts.length + irisAutomations.length;
  const firingCount = alerts.filter((a) => a.firing).length;

  const activityEntries = useMemo(() => {
    type Entry = {
      id: string;
      timestampMs: number;
      status: 'Firing' | 'Success' | 'Failed' | 'Resolved';
      title: string;
      sub: string;
      detail: string;
      alert?: DeviceAlert;
    };
    const entries: Entry[] = [];

    for (const a of alerts) {
      if (!a.lastTriggeredAt && !a.firing) continue;
      const ts = a.lastTriggeredAt ? new Date(a.lastTriggeredAt).getTime() : Date.now();
      const dev = deviceBySerial.get(a.serial);
      const targets = a.integrationIds
        .map((id) => integrationById.get(id)?.name)
        .filter(Boolean)
        .join(', ');
      entries.push({
        id: `alert-${a.id}`,
        timestampMs: ts,
        status: a.firing ? 'Firing' : 'Resolved',
        title: a.name,
        sub: `#${a.serial}${dev ? ` · ${dev.name}` : ''}`,
        detail: targets ? `Delivered to ${targets}` : 'No delivery channels',
        alert: a,
      });
    }

    for (const auto of irisAutomations) {
      for (const run of auto.runs ?? []) {
        entries.push({
          id: `iris-${auto.id}-${run.id}`,
          timestampMs: run.finishedAt || run.startedAt,
          status: run.status === 'error' ? 'Failed' : 'Success',
          title: auto.title || 'Iris Automation',
          sub: 'Iris AI',
          detail: run.error || run.summary || auto.prompt,
        });
      }
    }

    const cutoff = Date.now() - ACTIVITY_RETENTION_MS;
    return entries
      .filter((e) => e.timestampMs >= cutoff)
      .sort((a, b) => b.timestampMs - a.timestampMs);
  }, [alerts, irisAutomations, deviceBySerial, integrationById]);

  const recentActivity = useMemo(
    () => activityEntries.filter((e) => !archivedIds.has(e.id)),
    [activityEntries, archivedIds],
  );
  const archivedActivity = useMemo(
    () => activityEntries.filter((e) => archivedIds.has(e.id)),
    [activityEntries, archivedIds],
  );
  const visibleActivity = activityView === 'recent' ? recentActivity : archivedActivity;

  const filteredAlerts = useMemo(() => {
    if (filter === 'iris') return [];
    const q = search.trim().toLowerCase();
    return alerts.filter((a) => {
      if (filter === 'firing' && !a.firing) return false;
      if (filter === 'paused' && a.enabled) return false;
      if (!q) return true;
      const dev = deviceBySerial.get(a.serial);
      return (
        a.name.toLowerCase().includes(q) ||
        String(a.serial).includes(q) ||
        Boolean(dev?.name?.toLowerCase().includes(q)) ||
        Boolean(a.query?.toLowerCase().includes(q))
      );
    });
  }, [alerts, filter, search, deviceBySerial]);

  const filteredIris = useMemo(() => {
    if (filter === 'threshold' || filter === 'firing') return [];
    const q = search.trim().toLowerCase();
    return irisAutomations.filter((auto) => {
      if (filter === 'paused' && auto.enabled) return false;
      if (!q) return true;
      return (
        auto.title.toLowerCase().includes(q) ||
        auto.prompt.toLowerCase().includes(q)
      );
    });
  }, [irisAutomations, filter, search]);

  const handleSaveAlert = async (
    serial: number,
    payload: SaveAlertPayload,
    editingId?: string,
  ) => {
    if (editingId) {
      await api.alerts.update(serial, editingId, payload);
    } else {
      await api.alerts.create(serial, payload);
    }
    await queryClient.invalidateQueries({ queryKey: ['alerts', 'all'] });
  };

  const handleSaveIris = async (
    payload: {
      title: string;
      prompt: string;
      intervalMinutes: AssistantAutomationInterval;
      delivery: AssistantAutomationDelivery;
    },
    editingId?: string,
  ) => {
    if (editingId) {
      await api.assistant.updateAutomation(editingId, payload);
    } else {
      await api.assistant.createAutomation(payload);
    }
    await queryClient.invalidateQueries({ queryKey: ['assistant', 'automations'] });
  };

  const handleTestAlert = async (alert: DeviceAlert) => {
    setBusyKey(`test-${alert.id}`);
    try {
      const results = await api.alerts.testAlert(alert.serial, alert.id);
      const okCount = results.filter((r) => r.ok).length;
      const allOk = results.length > 0 && okCount === results.length;
      setInlineNotice((prev) => ({
        ...prev,
        [alert.id]: {
          ok: allOk,
          text:
            results.length === 0
              ? 'No integrations attached to this rule.'
              : allOk
                ? `Test delivered to ${okCount} channel${okCount === 1 ? '' : 's'}.`
                : `Delivered ${okCount}/${results.length} channels (${results.find((r) => !r.ok)?.error ?? 'error'}).`,
        },
      }));
    } catch (err) {
      setInlineNotice((prev) => ({
        ...prev,
        [alert.id]: { ok: false, text: err instanceof Error ? err.message : 'Test failed.' },
      }));
    } finally {
      setBusyKey(null);
    }
  };

  const handleMuteToggle = async (alert: DeviceAlert) => {
    setBusyKey(`mute-${alert.id}`);
    try {
      const muted = isAlertMuted(alert);
      await api.alerts.update(alert.serial, alert.id, {
        mutedUntil: muted ? null : new Date(Date.now() + 60 * 60_000),
      });
      await queryClient.invalidateQueries({ queryKey: ['alerts', 'all'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update mute state.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunIris = async (auto: AssistantAutomation) => {
    setBusyKey(`run-${auto.id}`);
    try {
      await api.assistant.runAutomationNow(auto.id);
      setInlineNotice((prev) => ({
        ...prev,
        [auto.id]: { ok: true, text: 'Run started — results will appear in Activity.' },
      }));
      await queryClient.invalidateQueries({ queryKey: ['assistant', 'automations'] });
    } catch (err) {
      setInlineNotice((prev) => ({
        ...prev,
        [auto.id]: { ok: false, text: err instanceof Error ? err.message : 'Failed to start run.' },
      }));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleIris = async (auto: AssistantAutomation) => {
    setBusyKey(`toggle-${auto.id}`);
    try {
      await api.assistant.updateAutomation(auto.id, { enabled: !auto.enabled });
      await queryClient.invalidateQueries({ queryKey: ['assistant', 'automations'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update automation.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyKey('delete');
    try {
      if (deleteTarget.kind === 'alert') {
        await api.alerts.remove(deleteTarget.alert.serial, deleteTarget.alert.id);
        await queryClient.invalidateQueries({ queryKey: ['alerts', 'all'] });
      } else {
        await api.assistant.deleteAutomation(deleteTarget.automation.id);
        await queryClient.invalidateQueries({ queryKey: ['assistant', 'automations'] });
      }
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete rule.');
    } finally {
      setBusyKey(null);
    }
  };

  const isLoadingRules =
    (irisQuery.isPending && !irisQuery.data) ||
    (isTeamMember && canUseAlertsAndWebhooks && devices.length > 0 && alertsQuery.isPending && !alertsQuery.data);

  return (
    <div className="automations-panel">
      <div className="automations-panel__top-actions">
        <div className="ui-tabs" role="tablist" aria-label="Automations sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'rules'}
            className={`ui-tab ${activeTab === 'rules' ? 'ui-tab--active' : ''}`}
            onClick={() => onTabChange('rules')}
          >
            <IconBolt size={15} strokeWidth={1.5} />
            <span>Rules</span>
            <span className="automations-panel__tab-count">{totalRulesCount}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'integrations'}
            className={`ui-tab ${activeTab === 'integrations' ? 'ui-tab--active' : ''}`}
            onClick={() => onTabChange('integrations')}
          >
            <IconPlugConnected size={15} strokeWidth={1.5} />
            <span>Integrations</span>
            <span className="automations-panel__tab-count">{integrations.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'reports'}
            className={`ui-tab ${activeTab === 'reports' ? 'ui-tab--active' : ''}`}
            onClick={() => onTabChange('reports')}
          >
            <IconFileTypePdf size={15} strokeWidth={1.5} />
            <span>Reports</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'activity'}
            className={`ui-tab ${activeTab === 'activity' ? 'ui-tab--active' : ''}`}
            onClick={() => onTabChange('activity')}
          >
            <IconHistory size={15} strokeWidth={1.5} />
            <span>Activity</span>
            <span className="automations-panel__tab-count">{recentActivity.length}</span>
          </button>
        </div>

        {activeTab === 'rules' && (
          <Button variant="primary" onClick={() => setModalTarget({ kind: 'create' })}>
            <IconPlus size={15} strokeWidth={1.5} />
            New rule
          </Button>
        )}

        {activeTab === 'reports' && isTeamMember && isTeamManager && canUseAutomatedReports && (
          <Button variant="primary" onClick={() => setReportsModalOpen(true)}>
            <IconPlus size={15} strokeWidth={1.5} />
            New report
          </Button>
        )}
      </div>

      {error && (
        <p className="automations-panel__error" role="alert">
          {error}
        </p>
      )}

      {activeTab === 'rules' && (
        <>
          <div className="automations-panel__toolbar">
            <div className="automations-panel__search">
              <IconSearch size={15} strokeWidth={1.5} className="automations-panel__search-icon" />
              <input
                type="search"
                className="automations-panel__search-input"
                placeholder="Filter rules or devices..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Filter rules or devices"
              />
            </div>

            <div className="automations-panel__filters" role="group" aria-label="Rule filters">
              {(
                [
                  ['all', 'All'],
                  ['threshold', 'Alerts'],
                  ['iris', 'Iris'],
                  ['firing', firingCount > 0 ? `Firing (${firingCount})` : 'Firing'],
                ] as [FilterKind, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`automations-panel__filter-pill ${filter === key ? 'automations-panel__filter-pill--active' : ''}`}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {isLoadingRules ? (
            <SkeletonRows count={3} height={116} />
          ) : filteredAlerts.length === 0 && filteredIris.length === 0 ? (
            <div className="automations-panel__empty">
              <p>No rules match your current filter.</p>
              <Button variant="primary" onClick={() => setModalTarget({ kind: 'create' })}>
                <IconPlus size={15} strokeWidth={1.5} />
                Create your first rule
              </Button>
            </div>
          ) : (
            <div className="automations-panel__list">
              {filteredAlerts.map((alert) => {
                const muted = isAlertMuted(alert);
                const dev = deviceBySerial.get(alert.serial);
                const notice = inlineNotice[alert.id];
                const conditions = alert.conditions ?? [];
                return (
                  <article
                    key={`alert-${alert.id}`}
                    className={`automations-panel__card ${alert.firing ? 'automations-panel__card--firing' : ''}`}
                  >
                    <div className="automations-panel__card-top">
                      <div className="automations-panel__card-title-group">
                        <span
                          className="automations-panel__kind-icon"
                          title={alert.kind === 'connectivity' ? 'Device status alert' : 'Device alert'}
                        >
                          {alert.kind === 'connectivity'
                            ? <IconWifiOff size={15} strokeWidth={1.5} />
                            : <IconGauge size={15} strokeWidth={1.5} />}
                        </span>
                        <span className="automations-panel__card-title">{alert.name}</span>
                        <span className="automations-panel__device-tag">
                          #{alert.serial}
                          {dev ? ` · ${dev.name}` : ''}
                        </span>
                        {alert.firing && (
                          <span className="automations-panel__pill automations-panel__pill--error">
                            {alert.kind === 'connectivity' ? 'Offline' : 'Firing'}
                          </span>
                        )}
                        {!alert.firing && muted && (
                          <span className="automations-panel__pill">Muted</span>
                        )}
                        {!alert.firing && !muted && !alert.enabled && (
                          <span className="automations-panel__pill">Paused</span>
                        )}
                      </div>

                      <div className="automations-panel__card-actions">
                        <Tooltip content="Send test">
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={`Send test for ${alert.name}`}
                            disabled={busyKey === `test-${alert.id}`}
                            onClick={() => void handleTestAlert(alert)}
                          >
                            <IconSend size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                        <Tooltip content={muted ? 'Unmute' : 'Mute 1h'}>
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={muted ? `Unmute ${alert.name}` : `Mute ${alert.name} for 1 hour`}
                            disabled={busyKey === `mute-${alert.id}`}
                            onClick={() => void handleMuteToggle(alert)}
                          >
                            {muted ? <IconBell size={14} strokeWidth={1.5} /> : <IconBellOff size={14} strokeWidth={1.5} />}
                          </button>
                        </Tooltip>
                        <Tooltip content="Edit rule">
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={`Edit ${alert.name}`}
                            onClick={() => setModalTarget({ kind: 'edit-alert', alert })}
                          >
                            <IconEdit size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                        <Tooltip content="Delete rule">
                          <button
                            type="button"
                            className="automations-panel__icon-btn automations-panel__icon-btn--danger"
                            aria-label={`Delete ${alert.name}`}
                            onClick={() => setDeleteTarget({ kind: 'alert', alert })}
                          >
                            <IconTrash size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                      </div>
                    </div>

                    <div className="automations-panel__conditions">
                      {alert.kind === 'connectivity' ? (
                        <>
                          {alert.notifyOffline !== false && (
                            <span className="automations-panel__cond-chip">
                              Offline &gt; {alert.offlineThresholdMinutes ?? 15}m
                            </span>
                          )}
                          {alert.notifyOnline !== false && (
                            <span className="automations-panel__cond-chip">
                              Back online
                            </span>
                          )}
                        </>
                      ) : alert.query ? (
                        <button
                          type="button"
                          className="automations-panel__sql-chip"
                          onClick={() => setDetailsAlert(alert)}
                          title={alert.query}
                        >
                          <code>{compactSql(alert.query)}</code>
                        </button>
                      ) : (
                        <>
                          {conditions.slice(0, 2).map((cond, idx) => (
                            <span key={idx} className="automations-panel__cond-chip">
                              {formatAlertCondition(cond)}
                            </span>
                          ))}
                          {conditions.length > 2 && (
                            <button
                              type="button"
                              className="automations-panel__cond-more"
                              onClick={() => setDetailsAlert(alert)}
                            >
                              &amp; {conditions.length - 2} more
                            </button>
                          )}
                        </>
                      )}
                    </div>

                    <div className="automations-panel__card-foot">
                      <div className="automations-panel__channels">
                        {alert.integrationIds.length === 0 ? (
                          <span className="automations-panel__channel-item">No channels</span>
                        ) : (
                          alert.integrationIds.map((id) => {
                            const int = integrationById.get(id);
                            return (
                              <span key={id} className="automations-panel__channel-item">
                                {int ? integrationIcon(int.provider) : <IconPlugConnected size={13} strokeWidth={1.5} />}
                                <span>{int?.name ?? id}</span>
                              </span>
                            );
                          })
                        )}
                      </div>

                      <div className="automations-panel__meta">
                        <span>
                          {alert.kind === 'connectivity' && !alert.repeatWhileOffline
                            ? 'Once per outage'
                            : `Every ${alert.repeatIntervalMinutes}m`}
                        </span>
                        <span className={alert.firing ? 'automations-panel__meta-error' : ''}>
                          {alert.firing
                            ? `Fired ${formatRelative(alert.lastTriggeredAt)}`
                            : `Last: ${formatRelative(alert.lastTriggeredAt)}`}
                        </span>
                      </div>
                    </div>

                    {notice && (
                      <p
                        className={`automations-panel__inline-msg ${notice.ok ? '' : 'automations-panel__inline-msg--error'}`}
                      >
                        {notice.text}
                      </p>
                    )}
                  </article>
                );
              })}

              {filteredIris.map((auto) => {
                const notice = inlineNotice[auto.id];
                const isError = auto.lastRunStatus === 'error';
                return (
                  <article key={`iris-${auto.id}`} className="automations-panel__card">
                    <div className="automations-panel__card-top">
                      <div className="automations-panel__card-title-group">
                        <span className="automations-panel__kind-icon" title="Iris AI automation">
                          <IconSparkles size={15} strokeWidth={1.5} />
                        </span>
                        <span className="automations-panel__card-title">
                          {auto.title || 'Untitled Iris automation'}
                        </span>
                        {!auto.enabled && (
                          <span className="automations-panel__pill">Paused</span>
                        )}
                      </div>

                      <div className="automations-panel__card-actions">
                        <Tooltip content="Run now">
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={`Run ${auto.title || 'automation'} now`}
                            disabled={busyKey === `run-${auto.id}`}
                            onClick={() => void handleRunIris(auto)}
                          >
                            <IconBolt size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                        <Tooltip content={auto.enabled ? 'Pause' : 'Resume'}>
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={auto.enabled ? `Pause ${auto.title || 'automation'}` : `Resume ${auto.title || 'automation'}`}
                            disabled={busyKey === `toggle-${auto.id}`}
                            onClick={() => void handleToggleIris(auto)}
                          >
                            {auto.enabled ? <IconPlayerPause size={14} strokeWidth={1.5} /> : <IconPlayerPlay size={14} strokeWidth={1.5} />}
                          </button>
                        </Tooltip>
                        <Tooltip content="Edit rule">
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={`Edit ${auto.title || 'automation'}`}
                            onClick={() => setModalTarget({ kind: 'edit-iris', automation: auto })}
                          >
                            <IconEdit size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                        <Tooltip content="Delete rule">
                          <button
                            type="button"
                            className="automations-panel__icon-btn automations-panel__icon-btn--danger"
                            aria-label={`Delete ${auto.title || 'automation'}`}
                            onClick={() => setDeleteTarget({ kind: 'iris', automation: auto })}
                          >
                            <IconTrash size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                      </div>
                    </div>

                    <p className="automations-panel__summary-line">{auto.prompt}</p>

                    <div className="automations-panel__card-foot">
                      <div className="automations-panel__channels">
                        {(auto.delivery === 'push' || auto.delivery === 'both') && (
                          <span className="automations-panel__channel-item">
                            <IconDeviceMobile size={13} strokeWidth={1.5} />
                            <span>Push</span>
                          </span>
                        )}
                        {(auto.delivery === 'email' || auto.delivery === 'both') && (
                          <span className="automations-panel__channel-item">
                            <IconMail size={13} strokeWidth={1.5} />
                            <span>Email</span>
                          </span>
                        )}
                      </div>

                      <div className="automations-panel__meta">
                        <span>{formatIrisInterval(auto.intervalMinutes)}</span>
                        <span className={isError ? 'automations-panel__meta-error' : ''}>
                          {auto.lastRunAt
                            ? `${isError ? 'Failed' : 'Ran'} ${formatRelative(auto.lastRunAt)}`
                            : `Next: ${formatRelative(auto.nextRunAt)}`}
                        </span>
                      </div>
                    </div>

                    {notice && (
                      <p
                        className={`automations-panel__inline-msg ${notice.ok ? '' : 'automations-panel__inline-msg--error'}`}
                      >
                        {notice.text}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {activeTab === 'integrations' && (
        <>
          {!isTeamMember || !canUseAlertsAndWebhooks ? (
            <div className="automations-panel__empty">
              <p>Team integrations and webhooks are available on Plus and all team plans.</p>
              <Button variant="primary" onClick={onNavigateCredits}>
                View plans
              </Button>
            </div>
          ) : (
            <IntegrationsPanel isManager={isTeamManager} />
          )}
        </>
      )}

      {activeTab === 'reports' && (
        <ReportsTab
          isTeamMember={isTeamMember}
          isTeamManager={isTeamManager}
          canUseAutomatedReports={canUseAutomatedReports}
          devices={devices}
          onNavigateCredits={onNavigateCredits}
          createModalOpen={reportsModalOpen}
          onCloseCreateModal={() => setReportsModalOpen(false)}
        />
      )}

      {activeTab === 'activity' && (
        <>
          <div className="automations-panel__toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div className="automations-panel__filters" role="group" aria-label="Activity view">
                <button
                  type="button"
                  aria-pressed={activityView === 'recent'}
                  className={`automations-panel__filter-pill ${activityView === 'recent' ? 'automations-panel__filter-pill--active' : ''}`}
                  onClick={() => setActivityView('recent')}
                >
                  Recent ({recentActivity.length})
                </button>
                <button
                  type="button"
                  aria-pressed={activityView === 'archived'}
                  className={`automations-panel__filter-pill ${activityView === 'archived' ? 'automations-panel__filter-pill--active' : ''}`}
                  onClick={() => setActivityView('archived')}
                >
                  Archived ({archivedActivity.length})
                </button>
              </div>
              <span className="automations-panel__retention-note">
                Retained for {ACTIVITY_RETENTION_DAYS} days
              </span>
            </div>

            {activityView === 'recent' && recentActivity.length > 0 && (
              <Button
                variant="secondary"
                onClick={() =>
                  updateArchivedIds((prev) => {
                    const next = new Set(prev);
                    for (const e of recentActivity) next.add(e.id);
                    return next;
                  })
                }
              >
                <IconArchive size={14} strokeWidth={1.5} />
                Archive all
              </Button>
            )}
            {activityView === 'archived' && archivedActivity.length > 0 && (
              <Button
                variant="secondary"
                onClick={() =>
                  updateArchivedIds((prev) => {
                    const next = new Set(prev);
                    for (const e of archivedActivity) next.delete(e.id);
                    return next;
                  })
                }
              >
                <IconArchiveOff size={14} strokeWidth={1.5} />
                Restore all
              </Button>
            )}
          </div>

          {visibleActivity.length === 0 ? (
            <div className="automations-panel__empty">
              <p>
                {activityView === 'recent'
                  ? 'No recent alert firings or Iris automation runs.'
                  : 'No archived activity.'}
              </p>
            </div>
          ) : (
            <div className="automations-panel__activity-list">
              {visibleActivity.map((entry) => {
                const isErr = entry.status === 'Firing' || entry.status === 'Failed';
                const isArchived = archivedIds.has(entry.id);
                const alertConditions = entry.alert?.conditions ?? [];
                return (
                  <div
                    key={entry.id}
                    className={`automations-panel__activity-row ${entry.alert ? 'automations-panel__activity-row--clickable' : ''}`}
                    role={entry.alert ? 'button' : undefined}
                    tabIndex={entry.alert ? 0 : undefined}
                    onClick={entry.alert ? () => setDetailsAlert(entry.alert!) : undefined}
                    onKeyDown={
                      entry.alert
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setDetailsAlert(entry.alert!);
                            }
                          }
                        : undefined
                    }
                  >
                    <div className="automations-panel__activity-main">
                      <span
                        className={`automations-panel__activity-dot ${isErr ? 'automations-panel__activity-dot--error' : ''}`}
                        aria-hidden="true"
                      />
                      <div className="automations-panel__activity-body">
                        <div className="automations-panel__activity-head">
                          <span className="automations-panel__card-title">{entry.title}</span>
                          <span className="automations-panel__activity-sub">{entry.sub}</span>
                        </div>
                        {entry.alert ? (
                          <div className="automations-panel__conditions">
                            {entry.alert.query ? (
                              <span className="automations-panel__cond-chip automations-panel__sql-inline">
                                {compactSql(entry.alert.query)}
                              </span>
                            ) : (
                              <>
                                {alertConditions.slice(0, 2).map((cond, idx) => (
                                  <span key={idx} className="automations-panel__cond-chip">
                                    {formatAlertCondition(cond)}
                                  </span>
                                ))}
                                {alertConditions.length > 2 && (
                                  <span className="automations-panel__cond-more automations-panel__cond-more--static">
                                    &amp; {alertConditions.length - 2} more
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        ) : (
                          <p className="automations-panel__activity-detail">{entry.detail}</p>
                        )}
                      </div>
                    </div>
                    <div className="automations-panel__activity-right">
                      <div className="automations-panel__activity-meta">
                        <span className={`automations-panel__pill ${isErr ? 'automations-panel__pill--error' : ''}`}>
                          {entry.status}
                        </span>
                        <span className="automations-panel__activity-time">
                          {new Date(entry.timestampMs).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                      <Tooltip content={isArchived ? 'Restore' : 'Archive'}>
                        <button
                          type="button"
                          className="automations-panel__icon-btn"
                          aria-label={isArchived ? `Restore ${entry.title}` : `Archive ${entry.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            updateArchivedIds((prev) => {
                              const next = new Set(prev);
                              if (isArchived) next.delete(entry.id);
                              else next.add(entry.id);
                              return next;
                            });
                          }}
                        >
                          {isArchived ? <IconArchiveOff size={14} strokeWidth={1.5} /> : <IconArchive size={14} strokeWidth={1.5} />}
                        </button>
                      </Tooltip>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <UnifiedRuleModal
        target={modalTarget}
        devices={devices}
        integrations={integrations}
        canUseAlertsAndWebhooks={isTeamMember && canUseAlertsAndWebhooks}
        onClose={() => setModalTarget(null)}
        onSaveAlert={handleSaveAlert}
        onSaveIris={handleSaveIris}
      />

      <RuleDetailsModal
        alert={detailsAlert}
        device={detailsAlert ? deviceBySerial.get(detailsAlert.serial) : undefined}
        integrations={integrations}
        onClose={() => setDetailsAlert(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete automation rule"
        confirmText="Delete"
        isDangerous
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
        confirmDisabled={busyKey === 'delete'}
      >
        {deleteTarget?.kind === 'alert'
          ? `Delete alert rule "${deleteTarget.alert.name}"?`
          : `Delete Iris automation "${deleteTarget?.automation.title || 'Untitled'}"?`}
      </ConfirmDialog>
    </div>
  );
}
