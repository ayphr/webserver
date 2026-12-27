import {
  ALERT_METRIC_META,
  formatAlertCondition,
  type Device,
  type DeviceAlert,
  type Integration,
} from '@common';
import {
  IconAlertCircle,
  IconBellOff,
  IconBrandDiscord,
  IconBrandSlack,
  IconCheck,
  IconClock,
  IconDeviceMobile,
  IconPlayerPause,
  IconPlugConnected,
} from '@tabler/icons-react';
import { Button, Modal } from '../common';

function integrationIcon(provider: Integration['provider']) {
  if (provider === 'discord') return <IconBrandDiscord size={13} strokeWidth={1.5} />;
  if (provider === 'slack') return <IconBrandSlack size={13} strokeWidth={1.5} />;
  if (provider === 'sms') return <IconDeviceMobile size={13} strokeWidth={1.5} />;
  return <IconPlugConnected size={13} strokeWidth={1.5} />;
}

function formatLastFired(dateVal?: Date | string | null): string {
  if (!dateVal) return 'Never';
  const d = new Date(dateVal);
  if (!Number.isFinite(d.getTime())) return 'Never';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function RuleDetailsModal({
  alert,
  device,
  integrations,
  onClose,
}: {
  alert: DeviceAlert | null;
  device?: Device;
  integrations: Integration[];
  onClose: () => void;
}) {
  if (!alert) return null;

  const integrationById = new Map(integrations.map((i) => [i.id, i]));
  const isConnectivity = alert.kind === 'connectivity';
  const muted = Boolean(alert.mutedUntil && new Date(alert.mutedUntil).getTime() > Date.now());
  const statusLabel = alert.firing
    ? (isConnectivity ? 'Offline' : 'Firing')
    : muted
      ? 'Muted'
      : alert.enabled
        ? 'Active'
        : 'Paused';

  const statusIcon = alert.firing ? (
    <IconAlertCircle size={12} strokeWidth={1.6} />
  ) : muted ? (
    <IconBellOff size={12} strokeWidth={1.5} />
  ) : alert.enabled ? (
    <IconCheck size={12} strokeWidth={1.5} />
  ) : (
    <IconPlayerPause size={12} strokeWidth={1.5} />
  );

  const conditions = alert.conditions ?? [];

  return (
    <Modal isOpen={true} onClose={onClose} title={alert.name} size="md" showCancel={false}>
      <div className="rule-details">
        <div className="rule-details__header-bar">
          <div className="rule-details__meta-row">
            <span className={`automations-panel__pill ${alert.firing ? 'automations-panel__pill--error' : ''}`}>
              {statusIcon}
              <span>{statusLabel}</span>
            </span>
            <span className="rule-details__device-chip">
              #{alert.serial}
              {device ? ` · ${device.name}` : ''}
            </span>
          </div>
          <span className="rule-details__timestamp">
            <IconClock size={12} strokeWidth={1.5} />
            <span>Last triggered: {formatLastFired(alert.lastTriggeredAt)}</span>
          </span>
        </div>

        <div className="rule-details__section">
          {isConnectivity ? (
            <>
              <div className="rule-details__section-head">
                <span className="rule-builder__label">Device status rule</span>
                <span className="rule-details__logic-badge">Connectivity</span>
              </div>
              <div className="rule-details__cond-list">
                <div className="rule-details__cond-row">
                  <span className="rule-details__cond-metric">Offline threshold</span>
                  <span className="rule-details__cond-expr">{alert.offlineThresholdMinutes ?? 15} minutes without upload</span>
                </div>
                <div className="rule-details__cond-row">
                  <span className="rule-details__cond-metric">Notifications</span>
                  <span className="rule-details__cond-expr">
                    {[
                      alert.notifyOffline !== false ? 'Offline' : null,
                      alert.notifyOnline !== false ? 'Back online' : null,
                    ].filter(Boolean).join(' & ') || 'None'}
                  </span>
                </div>
                {alert.offlineSince && (
                  <div className="rule-details__cond-row">
                    <span className="rule-details__cond-metric">Offline since</span>
                    <span className="rule-details__cond-expr">{formatLastFired(alert.offlineSince)}</span>
                  </div>
                )}
                {alert.lastRecoveredAt && (
                  <div className="rule-details__cond-row">
                    <span className="rule-details__cond-metric">Last recovered</span>
                    <span className="rule-details__cond-expr">{formatLastFired(alert.lastRecoveredAt)}</span>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="rule-details__section-head">
                <span className="rule-builder__label">{alert.query ? 'SQL Query' : 'Conditions'}</span>
                <span className="rule-details__logic-badge">
                  {alert.query
                    ? 'Standard SQL'
                    : alert.logic === 'and'
                      ? 'All must match'
                      : 'Any can match'}
                </span>
              </div>
              {alert.query ? (
                <pre className="rule-details__sql-block">{alert.query}</pre>
              ) : (
                <div className="rule-details__cond-list">
                  {conditions.map((cond, idx) => {
                    const meta = ALERT_METRIC_META[cond.metric];
                    const fullExpr = formatAlertCondition(cond, false);
                    const exprWithoutMetric = fullExpr.startsWith(meta.label)
                      ? fullExpr.slice(meta.label.length).trim()
                      : fullExpr;
                    return (
                      <div key={idx} className="rule-details__cond-row">
                        <span className="rule-details__cond-metric">{meta.label}</span>
                        <span className="rule-details__cond-expr">{exprWithoutMetric}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <div className="rule-details__grid">
          <div className="rule-details__kv">
            <span className="rule-details__kv-label">Delivery channels</span>
            <div className="rule-details__channels">
              {alert.integrationIds.length === 0 ? (
                <span className="rule-details__kv-muted">None configured</span>
              ) : (
                alert.integrationIds.map((id) => {
                  const int = integrationById.get(id);
                  return (
                    <span key={id} className="automations-panel__cond-chip">
                      {int ? integrationIcon(int.provider) : <IconPlugConnected size={13} strokeWidth={1.5} />}
                      <span>{int?.name ?? id}</span>
                    </span>
                  );
                })
              )}
            </div>
          </div>

          <div className="rule-details__kv">
            <span className="rule-details__kv-label">Repeat cooldown</span>
            <span className="rule-details__kv-value">
              {isConnectivity && !alert.repeatWhileOffline
                ? 'Once per outage'
                : `Every ${alert.repeatIntervalMinutes}m`}
            </span>
          </div>
        </div>

        <div className="rule-builder__footer">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
