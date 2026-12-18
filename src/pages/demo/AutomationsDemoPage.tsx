import { useMemo, useState } from 'react';
import {
  IconArchive,
  IconArchiveOff,
  IconBell,
  IconBellOff,
  IconBolt,
  IconBrandDiscord,
  IconBrandSlack,
  IconDatabase,
  IconDeviceMobile,
  IconEdit,
  IconGauge,
  IconHistory,
  IconLayoutGrid,
  IconLayoutSidebar,
  IconMail,
  IconMapPin,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlugConnected,
  IconPlus,
  IconSearch,
  IconSend,
  IconSparkle2,
  IconSparkles,
  IconTerminal2,
  IconTrash,
  IconUsersGroup,
} from '@tabler/icons-react';
import {
  ACTIVITY_RETENTION_DAYS,
  ACTIVITY_RETENTION_MS,
  formatAlertCondition,
  type AlertCondition,
  type AlertLogic,
  type AssistantAutomation,
  type AssistantAutomationDelivery,
  type AssistantAutomationInterval,
  type Device,
  type DeviceAlert,
  type Integration,
} from '@common';
import logo from '../../assets/logo.svg';
import { Button, ConfirmDialog, Input, Modal, Tooltip } from '../../components/common';
import { RuleDetailsModal, UnifiedRuleModal, type RuleModalTarget } from '../../components/automations';
import '../../components/layout/Sidebar.css';
import '../../pages/dashboard/DashboardPage.css';
import '../../components/automations/AutomationsPanel.css';

type DemoTab = 'rules' | 'integrations' | 'activity';
type FilterKind = 'all' | 'threshold' | 'iris' | 'firing' | 'paused';

const DEMO_DEVICES: Device[] = [
  { serial: 4021, name: 'Lab Rack A', teamId: 'demo-team' } as Device,
  { serial: 1088, name: 'Freezer Bay 2', teamId: 'demo-team' } as Device,
  { serial: 2014, name: 'Greenhouse North', teamId: 'demo-team' } as Device,
];

const INITIAL_INTEGRATIONS: Integration[] = [
  {
    id: 'int-1',
    teamId: 'demo-team',
    name: 'Discord · #ops-alerts',
    provider: 'discord',
    webhookUrl: 'https://discord.com/api/webhooks/12948102...8a2f',
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 'int-2',
    teamId: 'demo-team',
    name: 'Slack · #infra',
    provider: 'slack',
    webhookUrl: 'https://hooks.slack.com/services/T0491A/B08...',
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 'int-3',
    teamId: 'demo-team',
    name: 'PagerDuty Events v2',
    provider: 'webhook',
    webhookUrl: 'https://events.pagerduty.com/v2/enqueue',
    enabled: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

const INITIAL_ALERTS: DeviceAlert[] = [
  {
    id: 'alert-1',
    serial: 4021,
    teamId: 'demo-team',
    name: 'Server Rack Overheat',
    enabled: true,
    logic: 'and',
    conditions: [
      { metric: 'temperature', operator: 'gt', value: 30 },
      { metric: 'humidity', operator: 'gt', value: 65 },
      { metric: 'vpd', operator: 'gt', value: 12 },
    ],
    integrationIds: ['int-1', 'int-2'],
    repeatIntervalMinutes: 15,
    firing: true,
    lastTriggeredAt: new Date(Date.now() - 4 * 60_000),
    mutedUntil: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 'alert-2',
    serial: 1088,
    teamId: 'demo-team',
    name: 'Cold Storage Frost Guard',
    enabled: true,
    logic: 'and',
    conditions: [{ metric: 'temperature', operator: 'gt', value: -18 }],
    integrationIds: ['int-3'],
    repeatIntervalMinutes: 5,
    firing: false,
    lastTriggeredAt: new Date(Date.now() - 180 * 60_000),
    mutedUntil: new Date(Date.now() + 55 * 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

const INITIAL_IRIS: AssistantAutomation[] = [
  {
    id: 'iris-1',
    title: 'Morning Greenhouse Digest',
    prompt:
      'Summarize overnight temperature & humidity anomalies across all Greenhouse sensors and highlight any battery or RSSI drops.',
    intervalMinutes: 1440,
    delivery: 'both',
    enabled: true,
    nextRunAt: Date.now() + 6 * 3600_000,
    lastRunAt: Date.now() - 6 * 3600_000,
    lastRunStatus: 'success',
    lastRunSummary: 'All 4 greenhouse sensors nominal overnight. Peak temp 24.1 °C at 03:15.',
    runs: [
      {
        id: 'run-1',
        startedAt: Date.now() - 6 * 3600_000 - 4200,
        finishedAt: Date.now() - 6 * 3600_000,
        status: 'success',
        summary: 'All 4 greenhouse sensors nominal overnight. Peak temp 24.1 °C at 03:15.',
      },
    ],
    createdAt: Date.now() - 86_400_000,
    updatedAt: Date.now() - 6 * 3600_000,
  },
  {
    id: 'iris-2',
    title: 'Weekly Pressure Drift Audit',
    prompt:
      'Compare 7-day barometric pressure trends across outdoor stations and flag calibration drift > 3 hPa.',
    intervalMinutes: 10080,
    delivery: 'email',
    enabled: false,
    nextRunAt: Date.now() + 48 * 3600_000,
    runs: [
      {
        id: 'run-2',
        startedAt: Date.now() - 11 * 3600_000 - 5000,
        finishedAt: Date.now() - 11 * 3600_000,
        status: 'error',
        error: 'PagerDuty Events v2 timed out after 5000ms · Retry scheduled',
      },
    ],
    createdAt: Date.now() - 172_800_000,
    updatedAt: Date.now() - 11 * 3600_000,
  },
];

function integrationIcon(provider: Integration['provider'], size = 13) {
  if (provider === 'discord') return <IconBrandDiscord size={size} strokeWidth={1.6} />;
  if (provider === 'slack') return <IconBrandSlack size={size} strokeWidth={1.6} />;
  return <IconPlugConnected size={size} strokeWidth={1.6} />;
}

export function AutomationsDemoPage() {
  const [activeTab, setActiveTab] = useState<DemoTab>('rules');
  const [filter, setFilter] = useState<FilterKind>('all');
  const [search, setSearch] = useState('');
  const [alerts, setAlerts] = useState<DeviceAlert[]>(INITIAL_ALERTS);
  const [iris, setIris] = useState<AssistantAutomation[]>(INITIAL_IRIS);
  const [integrations, setIntegrations] = useState<Integration[]>(INITIAL_INTEGRATIONS);
  const [modalTarget, setModalTarget] = useState<RuleModalTarget>(null);
  const [isIntegrationModalOpen, setIsIntegrationModalOpen] = useState(false);
  const [intName, setIntName] = useState('');
  const [intProvider, setIntProvider] = useState<Integration['provider']>('discord');
  const [intUrl, setIntUrl] = useState('');
  const [intError, setIntError] = useState<string | null>(null);
  const [detailsAlert, setDetailsAlert] = useState<DeviceAlert | null>(null);
  const [activityView, setActivityView] = useState<'recent' | 'archived'>('recent');
  const [archivedIds, setArchivedIds] = useState<Set<string>>(() => new Set(['a-alert-2']));
  const [deleteTarget, setDeleteTarget] = useState<
    { kind: 'alert'; alert: DeviceAlert } | { kind: 'iris'; automation: AssistantAutomation } | null
  >(null);
  const [notice, setNotice] = useState<Record<string, { ok: boolean; text: string }>>({});

  const deviceBySerial = useMemo(() => new Map(DEMO_DEVICES.map((d) => [d.serial, d])), []);
  const integrationById = useMemo(() => new Map(integrations.map((i) => [i.id, i])), [integrations]);

  const firingCount = alerts.filter((a) => a.firing).length;
  const totalRules = alerts.length + iris.length;

  const filteredAlerts = useMemo(() => {
    if (filter === 'iris') return [];
    const q = search.trim().toLowerCase();
    return alerts.filter((a) => {
      if (filter === 'firing' && !a.firing) return false;
      if (filter === 'paused' && a.enabled) return false;
      if (!q) return true;
      const dev = deviceBySerial.get(a.serial);
      return a.name.toLowerCase().includes(q) || String(a.serial).includes(q) || Boolean(dev?.name?.toLowerCase().includes(q));
    });
  }, [alerts, filter, search, deviceBySerial]);

  const filteredIris = useMemo(() => {
    if (filter === 'threshold' || filter === 'firing') return [];
    const q = search.trim().toLowerCase();
    return iris.filter((a) => {
      if (filter === 'paused' && a.enabled) return false;
      if (!q) return true;
      return a.title.toLowerCase().includes(q) || a.prompt.toLowerCase().includes(q);
    });
  }, [iris, filter, search]);

  const activityEntries = useMemo(() => {
    const rows: { id: string; timestampMs: number; time: string; status: 'Firing' | 'Success' | 'Failed' | 'Resolved'; title: string; sub: string; detail: string; alert?: DeviceAlert }[] = [];
    for (const a of alerts) {
      if (!a.lastTriggeredAt && !a.firing) continue;
      const ts = a.lastTriggeredAt ? new Date(a.lastTriggeredAt).getTime() : Date.now();
      rows.push({
        id: `a-${a.id}`,
        timestampMs: ts,
        time: new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        status: a.firing ? 'Firing' : 'Resolved',
        title: a.name,
        sub: `#${a.serial} · ${deviceBySerial.get(a.serial)?.name ?? ''}`,
        detail: `${a.conditions.map((c) => formatAlertCondition(c)).join(` ${a.logic.toUpperCase()} `)}`,
        alert: a,
      });
    }
    for (const auto of iris) {
      for (const r of auto.runs ?? []) {
        rows.push({
          id: `i-${r.id}`,
          timestampMs: r.finishedAt,
          time: new Date(r.finishedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          status: r.status === 'error' ? 'Failed' : 'Success',
          title: auto.title,
          sub: 'Iris AI',
          detail: r.error || r.summary || auto.prompt,
        });
      }
    }
    const cutoff = Date.now() - ACTIVITY_RETENTION_MS;
    return rows.filter((r) => r.timestampMs >= cutoff).sort((a, b) => b.timestampMs - a.timestampMs);
  }, [alerts, iris, deviceBySerial]);

  const recentActivity = useMemo(() => activityEntries.filter((e) => !archivedIds.has(e.id)), [activityEntries, archivedIds]);
  const archivedActivity = useMemo(() => activityEntries.filter((e) => archivedIds.has(e.id)), [activityEntries, archivedIds]);
  const visibleActivity = activityView === 'recent' ? recentActivity : archivedActivity;

  const handleSaveAlert = async (
    serial: number,
    payload: {
      name: string;
      logic: AlertLogic;
      conditions: AlertCondition[];
      integrationIds: string[];
      repeatIntervalMinutes: number;
      enabled: boolean;
    },
    editingId?: string,
  ) => {
    if (editingId) {
      setAlerts((prev) => prev.map((a) => (a.id === editingId ? { ...a, serial, ...payload } : a)));
    } else {
      setAlerts((prev) => [
        {
          id: `alert-${Date.now()}`,
          serial,
          teamId: 'demo-team',
          ...payload,
          firing: false,
          mutedUntil: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        ...prev,
      ]);
    }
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
      setIris((prev) => prev.map((a) => (a.id === editingId ? { ...a, ...payload } : a)));
    } else {
      setIris((prev) => [
        {
          id: `iris-${Date.now()}`,
          ...payload,
          enabled: true,
          nextRunAt: Date.now() + payload.intervalMinutes * 60_000,
          runs: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        ...prev,
      ]);
    }
  };

  return (
    <div className="dashboard-layout">
      <aside className="n-sidebar" aria-label="Demo navigation">
        <div className="n-sidebar__top">
          <div className="n-sidebar__brand">
            <div className="n-sidebar__logo-wrap">
              <img src={logo} alt="Ayphr" className="n-sidebar__logo" />
            </div>
            <span className="n-sidebar__title">Ayphr</span>
          </div>
          <span className="n-sidebar__collapse-btn" aria-hidden="true">
            <IconLayoutSidebar size={16} strokeWidth={1.5} />
          </span>
        </div>

        <div className="n-sidebar__search">
          <IconSearch size={15} strokeWidth={1.5} />
          <span style={{ color: 'var(--text-dim)', fontSize: 13 }}>Search...</span>
        </div>

        <div className="n-sidebar__section-label">Navigation</div>
        <nav className="n-sidebar__nav">
          {[
            ['Overview', <IconLayoutGrid key="ov" size={16} strokeWidth={1.5} />, null],
            ['Devices', <IconDatabase key="dv" size={16} strokeWidth={1.5} />, '12'],
            ['Queries', <IconTerminal2 key="qr" size={16} strokeWidth={1.5} />, null],
            ['Locations', <IconMapPin key="lc" size={16} strokeWidth={1.5} />, '4'],
            ['Iris', <IconSparkle2 key="ir" size={16} strokeWidth={1.5} />, null],
          ].map(([lbl, ic, cnt]) => (
            <div key={String(lbl)} className="n-sidebar__tab">
              <span className="n-sidebar__tab-icon">{ic}</span>
              <span className="n-sidebar__tab-label">{lbl}</span>
              {cnt && <span className="n-sidebar__badge">{cnt}</span>}
            </div>
          ))}
          <div className="n-sidebar__tab active">
            <span className="n-sidebar__tab-icon">
              <IconBolt size={16} strokeWidth={1.5} />
            </span>
            <span className="n-sidebar__tab-label">Automations</span>
            {firingCount > 0 && (
              <span
                className="n-sidebar__badge"
                style={{ background: 'var(--status-error-soft)', color: 'var(--status-error)' }}
              >
                {firingCount}
              </span>
            )}
          </div>
          <div className="n-sidebar__tab">
            <span className="n-sidebar__tab-icon">
              <IconUsersGroup size={16} strokeWidth={1.5} />
            </span>
            <span className="n-sidebar__tab-label">Team</span>
          </div>
        </nav>

        <div className="n-sidebar__footer" style={{ marginTop: 'auto' }}>
          <div className="n-sidebar__tab">
            <span className="n-sidebar__tab-icon">
              <IconBell size={16} strokeWidth={1.5} />
            </span>
            <span className="n-sidebar__tab-label">Notifications</span>
            <span className="n-sidebar__badge">2</span>
          </div>
        </div>
      </aside>

      <main className="dashboard-main">
        <section className="dashboard-panel dashboard-panel--wide">
          <header className="dashboard-panel__header">
            <div>
              <h1>Automations</h1>
              <p>Device alerts, Iris schedules, and delivery integrations.</p>
            </div>
          </header>

          <div className="automations-panel">
            <div className="automations-panel__top-actions">
              <div className="ui-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'rules'}
                  className={`ui-tab ${activeTab === 'rules' ? 'ui-tab--active' : ''}`}
                  onClick={() => setActiveTab('rules')}
                >
                  <IconBolt size={15} strokeWidth={1.5} />
                  <span>Rules</span>
                  <span className="automations-panel__tab-count">{totalRules}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'integrations'}
                  className={`ui-tab ${activeTab === 'integrations' ? 'ui-tab--active' : ''}`}
                  onClick={() => setActiveTab('integrations')}
                >
                  <IconPlugConnected size={15} strokeWidth={1.5} />
                  <span>Integrations</span>
                  <span className="automations-panel__tab-count">{integrations.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'activity'}
                  className={`ui-tab ${activeTab === 'activity' ? 'ui-tab--active' : ''}`}
                  onClick={() => setActiveTab('activity')}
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
              {activeTab === 'integrations' && (
                <Button
                  variant="primary"
                  onClick={() => {
                    setIntName('');
                    setIntProvider('discord');
                    setIntUrl('');
                    setIntError(null);
                    setIsIntegrationModalOpen(true);
                  }}
                >
                  <IconPlus size={15} strokeWidth={1.5} />
                  New integration
                </Button>
              )}
            </div>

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
                    />
                  </div>
                  <div className="automations-panel__filters">
                    {(
                      [
                        ['all', 'All'],
                        ['threshold', 'Alerts'],
                        ['iris', 'Iris'],
                        ['firing', firingCount > 0 ? `Firing (${firingCount})` : 'Firing'],
                      ] as [FilterKind, string][]
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        className={`automations-panel__filter-pill ${filter === k ? 'automations-panel__filter-pill--active' : ''}`}
                        onClick={() => setFilter(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="automations-panel__list">
                  {filteredAlerts.map((alert) => {
                    const muted = Boolean(alert.mutedUntil && new Date(alert.mutedUntil).getTime() > Date.now());
                    const dev = deviceBySerial.get(alert.serial);
                    const n = notice[alert.id];
                    return (
                      <article
                        key={alert.id}
                        className={`automations-panel__card ${alert.firing ? 'automations-panel__card--firing' : ''}`}
                      >
                        <div className="automations-panel__card-top">
                          <div className="automations-panel__card-title-group">
                            <span className="automations-panel__kind-icon" title="Device alert">
                              <IconGauge size={15} strokeWidth={1.5} />
                            </span>
                            <span className="automations-panel__card-title">{alert.name}</span>
                            <span className="automations-panel__device-tag">
                              #{alert.serial} · {dev?.name}
                            </span>
                            {alert.firing && (
                              <span className="automations-panel__pill automations-panel__pill--error">Firing</span>
                            )}
                            {!alert.firing && muted && (
                              <span className="automations-panel__pill">Muted</span>
                            )}
                          </div>
                          <div className="automations-panel__card-actions">
                            <Tooltip content="Send test">
                              <button
                                type="button"
                                className="automations-panel__icon-btn"
                                aria-label={`Send test for ${alert.name}`}
                                onClick={() =>
                                  setNotice((prev) => ({
                                    ...prev,
                                    [alert.id]: { ok: true, text: `Test delivered to ${alert.integrationIds.length} channel(s).` },
                                  }))
                                }
                              >
                                <IconSend size={14} strokeWidth={1.5} />
                              </button>
                            </Tooltip>
                            <Tooltip content={muted ? 'Unmute' : 'Mute 1h'}>
                              <button
                                type="button"
                                className="automations-panel__icon-btn"
                                aria-label={muted ? `Unmute ${alert.name}` : `Mute ${alert.name} for 1 hour`}
                                onClick={() =>
                                  setAlerts((prev) =>
                                    prev.map((a) =>
                                      a.id === alert.id
                                        ? { ...a, mutedUntil: muted ? null : new Date(Date.now() + 3600_000) }
                                        : a,
                                    ),
                                  )
                                }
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
                          {alert.conditions.slice(0, 2).map((c, idx) => (
                            <span key={idx} className="automations-panel__cond-chip">
                              {formatAlertCondition(c)}
                            </span>
                          ))}
                          {alert.conditions.length > 2 && (
                            <button
                              type="button"
                              className="automations-panel__cond-more"
                              onClick={() => setDetailsAlert(alert)}
                            >
                              &amp; {alert.conditions.length - 2} more
                            </button>
                          )}
                        </div>

                        <div className="automations-panel__card-foot">
                          <div className="automations-panel__channels">
                            {alert.integrationIds.map((id) => {
                              const int = integrationById.get(id);
                              return (
                                <span key={id} className="automations-panel__channel-item">
                                  {int ? integrationIcon(int.provider) : <IconPlugConnected size={13} strokeWidth={1.5} />}
                                  <span>{int?.name ?? id}</span>
                                </span>
                              );
                            })}
                          </div>
                          <div className="automations-panel__meta">
                            <span>Every {alert.repeatIntervalMinutes}m</span>
                            <span className={alert.firing ? 'automations-panel__meta-error' : ''}>
                              {alert.firing ? 'Fired 4m ago' : muted ? 'Muted · 1h' : 'Idle'}
                            </span>
                          </div>
                        </div>

                        {n && <p className="automations-panel__inline-msg">{n.text}</p>}
                      </article>
                    );
                  })}

                  {filteredIris.map((auto) => {
                    const n = notice[auto.id];
                    return (
                      <article key={auto.id} className="automations-panel__card">
                        <div className="automations-panel__card-top">
                          <div className="automations-panel__card-title-group">
                            <span className="automations-panel__kind-icon" title="Iris AI automation">
                              <IconSparkles size={15} strokeWidth={1.5} />
                            </span>
                            <span className="automations-panel__card-title">{auto.title}</span>
                            {!auto.enabled && (
                              <span className="automations-panel__pill">Paused</span>
                            )}
                          </div>
                          <div className="automations-panel__card-actions">
                            <Tooltip content="Run now">
                              <button
                                type="button"
                                className="automations-panel__icon-btn"
                                aria-label={`Run ${auto.title} now`}
                                onClick={() =>
                                  setNotice((prev) => ({
                                    ...prev,
                                    [auto.id]: { ok: true, text: 'Run started — results will appear in Activity.' },
                                  }))
                                }
                              >
                                <IconBolt size={14} strokeWidth={1.5} />
                              </button>
                            </Tooltip>
                            <Tooltip content={auto.enabled ? 'Pause' : 'Resume'}>
                              <button
                                type="button"
                                className="automations-panel__icon-btn"
                                aria-label={auto.enabled ? `Pause ${auto.title}` : `Resume ${auto.title}`}
                                onClick={() =>
                                  setIris((prev) => prev.map((a) => (a.id === auto.id ? { ...a, enabled: !a.enabled } : a)))
                                }
                              >
                                {auto.enabled ? <IconPlayerPause size={14} strokeWidth={1.5} /> : <IconPlayerPlay size={14} strokeWidth={1.5} />}
                              </button>
                            </Tooltip>
                            <Tooltip content="Edit rule">
                              <button
                                type="button"
                                className="automations-panel__icon-btn"
                                aria-label={`Edit ${auto.title}`}
                                onClick={() => setModalTarget({ kind: 'edit-iris', automation: auto })}
                              >
                                <IconEdit size={14} strokeWidth={1.5} />
                              </button>
                            </Tooltip>
                            <Tooltip content="Delete rule">
                              <button
                                type="button"
                                className="automations-panel__icon-btn automations-panel__icon-btn--danger"
                                aria-label={`Delete ${auto.title}`}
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
                            <span>{auto.intervalMinutes === 1440 ? 'Daily' : 'Weekly'}</span>
                            <span>{auto.enabled ? 'Ran 6h ago' : 'Paused'}</span>
                          </div>
                        </div>

                        {n && <p className="automations-panel__inline-msg">{n.text}</p>}
                      </article>
                    );
                  })}
                </div>
              </>
            )}

            {activeTab === 'integrations' && (
              <div className="automations-panel__list">
                {integrations.map((int) => {
                  const usedBy = alerts.filter((a) => a.integrationIds.includes(int.id)).length;
                  return (
                    <div key={int.id} className="automations-panel__int-row">
                      <div className="automations-panel__int-left">
                        <span className="automations-panel__int-icon">
                          {integrationIcon(int.provider, 20)}
                        </span>
                        <div className="automations-panel__int-info">
                          <div className="automations-panel__int-head">
                            <span className="automations-panel__card-title">{int.name}</span>
                            {!int.enabled && <span className="automations-panel__pill">Disabled</span>}
                            <span className="automations-panel__device-tag">
                              {usedBy} {usedBy === 1 ? 'rule' : 'rules'}
                            </span>
                          </div>
                          <span className="automations-panel__int-url">{int.webhookUrl}</span>
                          {notice[int.id] && <p className="automations-panel__inline-msg">{notice[int.id]!.text}</p>}
                        </div>
                      </div>
                      <div className="automations-panel__card-actions">
                        <Tooltip content="Send test webhook">
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={`Test ${int.name}`}
                            onClick={() =>
                              setNotice((prev) => ({
                                ...prev,
                                [int.id]: { ok: true, text: 'Test webhook delivered (200 OK).' },
                              }))
                            }
                          >
                            <IconSend size={14} strokeWidth={1.5} />
                          </button>
                        </Tooltip>
                        <Tooltip content={int.enabled ? 'Disable' : 'Enable'}>
                          <button
                            type="button"
                            className="automations-panel__icon-btn"
                            aria-label={int.enabled ? `Disable ${int.name}` : `Enable ${int.name}`}
                            onClick={() =>
                              setIntegrations((prev) => prev.map((i) => (i.id === int.id ? { ...i, enabled: !i.enabled } : i)))
                            }
                          >
                            {int.enabled ? <IconPlayerPause size={14} strokeWidth={1.5} /> : <IconPlayerPlay size={14} strokeWidth={1.5} />}
                          </button>
                        </Tooltip>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeTab === 'activity' && (
              <>
                <div className="automations-panel__toolbar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <div className="rule-builder__logic-toggle" role="group" aria-label="Activity view">
                      <button
                        type="button"
                        aria-pressed={activityView === 'recent'}
                        className={`rule-builder__logic-btn ${activityView === 'recent' ? 'rule-builder__logic-btn--active' : ''}`}
                        onClick={() => setActivityView('recent')}
                      >
                        Recent ({recentActivity.length})
                      </button>
                      <button
                        type="button"
                        aria-pressed={activityView === 'archived'}
                        className={`rule-builder__logic-btn ${activityView === 'archived' ? 'rule-builder__logic-btn--active' : ''}`}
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
                        setArchivedIds((prev) => {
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
                        setArchivedIds((prev) => {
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
                    <p>{activityView === 'recent' ? 'No recent activity.' : 'No archived activity.'}</p>
                  </div>
                ) : (
                  <div className="automations-panel__activity-list">
                    {visibleActivity.map((entry) => {
                      const isErr = entry.status === 'Firing' || entry.status === 'Failed';
                      const isArchived = archivedIds.has(entry.id);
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
                                  {entry.alert.conditions.slice(0, 2).map((c, idx) => (
                                    <span key={idx} className="automations-panel__cond-chip">
                                      {formatAlertCondition(c)}
                                    </span>
                                  ))}
                                  {entry.alert.conditions.length > 2 && (
                                    <span className="automations-panel__cond-more automations-panel__cond-more--static">
                                      &amp; {entry.alert.conditions.length - 2} more
                                    </span>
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
                              <span className="automations-panel__activity-time">{entry.time}</span>
                            </div>
                            <Tooltip content={isArchived ? 'Restore' : 'Archive'}>
                              <button
                                type="button"
                                className="automations-panel__icon-btn"
                                aria-label={isArchived ? `Restore ${entry.title}` : `Archive ${entry.title}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setArchivedIds((prev) => {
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
          </div>
        </section>
      </main>

      <UnifiedRuleModal
        target={modalTarget}
        devices={DEMO_DEVICES}
        integrations={integrations}
        canUseAlertsAndWebhooks={true}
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

      <Modal
        isOpen={isIntegrationModalOpen}
        onClose={() => setIsIntegrationModalOpen(false)}
        title="Add integration"
        size="md"
        showCancel={false}
      >
        <div className="rule-builder">
          {intError && (
            <p className="automations-panel__error" role="alert">
              {intError}
            </p>
          )}

          <div className="rule-builder__field">
            <span className="rule-builder__label">Provider</span>
            <div className="int-modal__provider-grid">
              {(
                [
                  ['discord', 'Discord', 'Channel webhook', <IconBrandDiscord key="d" size={20} strokeWidth={1.6} />],
                  ['slack', 'Slack', 'Incoming webhook', <IconBrandSlack key="s" size={20} strokeWidth={1.6} />],
                  ['webhook', 'Custom webhook', 'JSON POST endpoint', <IconPlugConnected key="w" size={20} strokeWidth={1.6} />],
                ] as [Integration['provider'], string, string, React.ReactNode][]
              ).map(([prov, titleStr, subStr, iconNode]) => (
                <button
                  key={prov}
                  type="button"
                  className={`int-modal__provider-card ${intProvider === prov ? 'int-modal__provider-card--active' : ''}`}
                  onClick={() => {
                    setIntProvider(prov);
                    setIntError(null);
                  }}
                >
                  {iconNode}
                  <span className="int-modal__provider-name">{titleStr}</span>
                  <span className="int-modal__provider-sub">{subStr}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rule-builder__field">
            <label className="rule-builder__label" htmlFor="demo-int-name">Name</label>
            <Input
              id="demo-int-name"
              value={intName}
              onChange={(e) => setIntName(e.target.value)}
              placeholder={
                intProvider === 'discord'
                  ? 'e.g. Discord · #ops-alerts'
                  : intProvider === 'slack'
                    ? 'e.g. Slack · #infra'
                    : 'e.g. PagerDuty Events v2'
              }
            />
          </div>

          <div className="rule-builder__field">
            <label className="rule-builder__label" htmlFor="demo-int-url">Webhook URL</label>
            <Input
              id="demo-int-url"
              value={intUrl}
              onChange={(e) => setIntUrl(e.target.value)}
              placeholder={
                intProvider === 'discord'
                  ? 'https://discord.com/api/webhooks/...'
                  : intProvider === 'slack'
                    ? 'https://hooks.slack.com/services/...'
                    : 'https://example.com/webhooks/ayphr'
              }
            />
          </div>

          <p className="int-modal__hint">
            Ayphr sends a signed JSON POST payload when an attached rule fires or recovers. You can send a test payload immediately after adding.
          </p>

          <div className="rule-builder__footer">
            <Button variant="secondary" onClick={() => setIsIntegrationModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const name = intName.trim();
                const url = intUrl.trim();
                if (!name) {
                  setIntError('Name is required.');
                  return;
                }
                if (!url) {
                  setIntError('Webhook URL is required.');
                  return;
                }
                try {
                  new URL(url);
                } catch {
                  setIntError('Enter a valid https:// webhook URL.');
                  return;
                }
                setIntegrations((prev) => [
                  {
                    id: `int-${Date.now()}`,
                    teamId: 'demo-team',
                    name,
                    provider: intProvider,
                    webhookUrl: url,
                    enabled: true,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                  },
                  ...prev,
                ]);
                setIsIntegrationModalOpen(false);
              }}
            >
              Add integration
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete automation rule"
        confirmText="Delete"
        isDangerous
        onConfirm={() => {
          if (deleteTarget?.kind === 'alert') {
            setAlerts((prev) => prev.filter((a) => a.id !== deleteTarget.alert.id));
          } else if (deleteTarget?.kind === 'iris') {
            setIris((prev) => prev.filter((a) => a.id !== deleteTarget.automation.id));
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      >
        {deleteTarget?.kind === 'alert'
          ? `Delete threshold rule "${deleteTarget.alert.name}"?`
          : `Delete Iris automation "${deleteTarget?.automation.title || 'Untitled'}"?`}
      </ConfirmDialog>
    </div>
  );
}
