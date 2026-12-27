import { useEffect, useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { EditorView, tooltips } from '@codemirror/view';
import {
  IconAlertCircle,
  IconBrandDiscord,
  IconBrandSlack,
  IconCheck,
  IconDeviceMobile,
  IconExternalLink,
  IconGauge,
  IconPlugConnected,
  IconSparkles,
  IconWifiOff,
} from '@tabler/icons-react';
import {
  ASSISTANT_AUTOMATION_DELIVERIES,
  ASSISTANT_AUTOMATION_INTERVALS,
  DEFAULT_ALERT_SQL_QUERY,
  formatSql,
  validateAlertSqlQuery,
  type AlertKind,
  type AssistantAutomation,
  type AssistantAutomationDelivery,
  type AssistantAutomationInterval,
  type Device,
  type DeviceAlert,
  type Integration,
} from '@common';
import { ayphrCodeTheme } from '../../lib/codeTheme';
import { EXTERNAL_URLS } from '../../lib/externalUrls';
import { sqlHover, sqlLanguage, sqlLinter } from '../../lib/sqlEditor';
import { Button, Checkbox, Input, Modal, Select } from '../common';

export type AlertDraft = {
  serial?: number;
  name?: string;
  query: string;
};

export type RuleModalTarget =
  | { kind: 'create'; draft?: AlertDraft }
  | { kind: 'edit-alert'; alert: DeviceAlert }
  | { kind: 'edit-iris'; automation: AssistantAutomation }
  | null;

type TriggerSource = 'threshold' | 'connectivity' | 'iris';

export type SaveAlertPayload = {
  name: string;
  kind?: AlertKind;
  query?: string;
  offlineThresholdMinutes?: number;
  notifyOffline?: boolean;
  notifyOnline?: boolean;
  repeatWhileOffline?: boolean;
  integrationIds: string[];
  repeatIntervalMinutes: number;
  enabled: boolean;
};

const REPEAT_OPTIONS = [
  { value: '1', label: 'Every 1m' },
  { value: '5', label: 'Every 5m' },
  { value: '10', label: 'Every 10m' },
  { value: '15', label: 'Every 15m' },
  { value: '30', label: 'Every 30m' },
  { value: '60', label: 'Every 1h' },
  { value: '360', label: 'Every 6h' },
  { value: '720', label: 'Every 12h' },
  { value: '1440', label: 'Every 24h' },
];

const OFFLINE_THRESHOLD_OPTIONS = [
  { value: '5', label: '5 minutes' },
  { value: '10', label: '10 minutes' },
  { value: '15', label: '15 minutes' },
  { value: '30', label: '30 minutes' },
  { value: '60', label: '1 hour' },
  { value: '180', label: '3 hours' },
  { value: '360', label: '6 hours' },
  { value: '720', label: '12 hours' },
  { value: '1440', label: '24 hours' },
];

const IRIS_INTERVAL_OPTIONS: { value: string; label: string }[] = ASSISTANT_AUTOMATION_INTERVALS.map((m) => ({
  value: String(m),
  label:
    m === 60
      ? 'Every hour'
      : m === 360
        ? 'Every 6 hours'
        : m === 720
          ? 'Every 12 hours'
          : m === 1440
            ? 'Daily'
            : 'Weekly',
}));

const IRIS_DELIVERY_OPTIONS: { value: AssistantAutomationDelivery; label: string }[] =
  ASSISTANT_AUTOMATION_DELIVERIES.map((d) => ({
    value: d,
    label: d === 'both' ? 'Push & email' : d === 'email' ? 'Email (3/day cap)' : 'Push notification',
  }));

function integrationIcon(provider: Integration['provider']) {
  if (provider === 'discord') return <IconBrandDiscord size={14} strokeWidth={1.5} />;
  if (provider === 'slack') return <IconBrandSlack size={14} strokeWidth={1.5} />;
  if (provider === 'sms') return <IconDeviceMobile size={14} strokeWidth={1.5} />;
  return <IconPlugConnected size={14} strokeWidth={1.5} />;
}

export function UnifiedRuleModal({
  target,
  devices,
  integrations,
  canUseAlertsAndWebhooks,
  onClose,
  onSaveAlert,
  onSaveIris,
}: {
  target: RuleModalTarget;
  devices: Device[];
  integrations: Integration[];
  canUseAlertsAndWebhooks: boolean;
  onClose: () => void;
  onSaveAlert: (serial: number, payload: SaveAlertPayload, editingId?: string) => Promise<void>;
  onSaveIris: (
    payload: {
      title: string;
      prompt: string;
      intervalMinutes: AssistantAutomationInterval;
      delivery: AssistantAutomationDelivery;
    },
    editingId?: string,
  ) => Promise<void>;
}) {
  const [trigger, setTrigger] = useState<TriggerSource>('threshold');
  const [name, setName] = useState('');

  // Alert state (SQL & connectivity)
  const [serial, setSerial] = useState<number>(devices[0]?.serial ?? 0);
  const [query, setQuery] = useState<string>(DEFAULT_ALERT_SQL_QUERY);
  const [offlineThresholdMinutes, setOfflineThresholdMinutes] = useState<number>(15);
  const [notifyOffline, setNotifyOffline] = useState<boolean>(true);
  const [notifyOnline, setNotifyOnline] = useState<boolean>(true);
  const [repeatWhileOffline, setRepeatWhileOffline] = useState<boolean>(false);
  const [integrationIds, setIntegrationIds] = useState<string[]>([]);
  const [repeatMinutes, setRepeatMinutes] = useState<number>(15);

  // Iris state
  const [prompt, setPrompt] = useState('');
  const [irisInterval, setIrisInterval] = useState<AssistantAutomationInterval>(1440);
  const [irisDelivery, setIrisDelivery] = useState<AssistantAutomationDelivery>('push');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setError(null);
    if (target.kind === 'edit-alert') {
      const isConnectivity = target.alert.kind === 'connectivity';
      setTrigger(isConnectivity ? 'connectivity' : 'threshold');
      setName(target.alert.name);
      setSerial(target.alert.serial);
      setQuery(target.alert.query?.trim() || DEFAULT_ALERT_SQL_QUERY);
      setOfflineThresholdMinutes(target.alert.offlineThresholdMinutes ?? 15);
      setNotifyOffline(target.alert.notifyOffline !== false);
      setNotifyOnline(target.alert.notifyOnline !== false);
      setRepeatWhileOffline(Boolean(target.alert.repeatWhileOffline));
      setIntegrationIds([...target.alert.integrationIds]);
      setRepeatMinutes(target.alert.repeatIntervalMinutes);
    } else if (target.kind === 'edit-iris') {
      setTrigger('iris');
      setName(target.automation.title);
      setPrompt(target.automation.prompt);
      setIrisInterval(target.automation.intervalMinutes);
      setIrisDelivery(target.automation.delivery);
    } else {
      const draft = target.draft;
      const defaultSerial = draft?.serial && devices.some((d) => d.serial === draft.serial)
        ? draft.serial
        : (devices[0]?.serial ?? 0);
      setTrigger(canUseAlertsAndWebhooks && devices.length > 0 ? 'threshold' : 'iris');
      setName(draft?.name ?? '');
      setSerial(defaultSerial);
      setQuery(draft?.query?.trim() || DEFAULT_ALERT_SQL_QUERY);
      setOfflineThresholdMinutes(15);
      setNotifyOffline(true);
      setNotifyOnline(true);
      setRepeatWhileOffline(false);
      setIntegrationIds(integrations.filter((i) => i.enabled).slice(0, 1).map((i) => i.id));
      setRepeatMinutes(15);
      setPrompt('');
      setIrisInterval(1440);
      setIrisDelivery('push');
    }
  }, [target, devices, integrations, canUseAlertsAndWebhooks]);

  const queryValidation = useMemo(() => validateAlertSqlQuery(query), [query]);

  if (!target) return null;

  const isEditing = target.kind !== 'create';

  const toggleIntegration = (id: string) => {
    setIntegrationIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleFormat = () => {
    if (!query.trim()) return;
    try {
      const formatted = formatSql(query.trim());
      if (formatted !== query) setQuery(formatted);
    } catch {
      // Leave query text untouched if formatting fails.
    }
  };

  const handleSubmit = async () => {
    setError(null);
    if (trigger === 'threshold') {
      if (!name.trim()) {
        setError('Rule name is required.');
        return;
      }
      if (!serial) {
        setError('Select a device.');
        return;
      }
      if (!queryValidation.valid || !queryValidation.normalized) {
        setError(queryValidation.error ?? 'Enter a valid standard SQL query.');
        return;
      }
      setSaving(true);
      try {
        await onSaveAlert(
          serial,
          {
            name: name.trim(),
            kind: 'sql',
            query: queryValidation.normalized,
            integrationIds,
            repeatIntervalMinutes: repeatMinutes,
            enabled: target.kind === 'edit-alert' ? target.alert.enabled : true,
          },
          target.kind === 'edit-alert' ? target.alert.id : undefined,
        );
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save rule.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (trigger === 'connectivity') {
      if (!name.trim()) {
        setError('Rule name is required.');
        return;
      }
      if (!serial) {
        setError('Select a device.');
        return;
      }
      if (!notifyOffline && !notifyOnline) {
        setError('Enable offline and/or back online notifications.');
        return;
      }
      setSaving(true);
      try {
        await onSaveAlert(
          serial,
          {
            name: name.trim(),
            kind: 'connectivity',
            offlineThresholdMinutes,
            notifyOffline,
            notifyOnline,
            repeatWhileOffline,
            integrationIds,
            repeatIntervalMinutes: repeatMinutes,
            enabled: target.kind === 'edit-alert' ? target.alert.enabled : true,
          },
          target.kind === 'edit-alert' ? target.alert.id : undefined,
        );
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save rule.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!prompt.trim()) {
      setError('Iris prompt is required.');
      return;
    }
    setSaving(true);
    try {
      await onSaveIris(
        {
          title: name.trim(),
          prompt: prompt.trim(),
          intervalMinutes: irisInterval,
          delivery: irisDelivery,
        },
        target.kind === 'edit-iris' ? target.automation.id : undefined,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save automation.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={isEditing ? 'Edit automation rule' : 'Create automation rule'}
      size="md"
      showCancel={false}
    >
      <div className="rule-builder">
        {error && (
          <p className="automations-panel__error" role="alert">
            {error}
          </p>
        )}

        <div className="rule-builder__field">
          <label className="rule-builder__label" htmlFor="rule-builder-name">
            Rule name
          </label>
          <Input
            id="rule-builder-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              trigger === 'connectivity'
                ? 'e.g. Warehouse Sensor Offline'
                : trigger === 'threshold'
                  ? 'e.g. Server Rack Overheat'
                  : 'e.g. Morning Greenhouse Digest'
            }
            maxLength={trigger === 'iris' ? 100 : 64}
          />
        </div>

        <div className="rule-builder__field">
          <span className="rule-builder__label">Trigger</span>
          <div className="rule-builder__trigger-grid">
            <button
              type="button"
              className={`rule-builder__trigger-card ${trigger === 'threshold' ? 'rule-builder__trigger-card--active' : ''}`}
              onClick={() => setTrigger('threshold')}
              disabled={isEditing || !canUseAlertsAndWebhooks || devices.length === 0}
            >
              <IconGauge size={15} strokeWidth={1.5} />
              <span>Device Alert</span>
            </button>

            <button
              type="button"
              className={`rule-builder__trigger-card ${trigger === 'connectivity' ? 'rule-builder__trigger-card--active' : ''}`}
              onClick={() => setTrigger('connectivity')}
              disabled={isEditing || !canUseAlertsAndWebhooks || devices.length === 0}
            >
              <IconWifiOff size={15} strokeWidth={1.5} />
              <span>Device Status</span>
            </button>

            <button
              type="button"
              className={`rule-builder__trigger-card ${trigger === 'iris' ? 'rule-builder__trigger-card--active' : ''}`}
              onClick={() => setTrigger('iris')}
              disabled={isEditing}
            >
              <IconSparkles size={15} strokeWidth={1.5} />
              <span>Iris Schedule</span>
            </button>
          </div>
        </div>

        {trigger === 'threshold' ? (
          <>
            <div className="rule-builder__section">
              <div className="rule-builder__section-top">
                <span className="rule-builder__label">SQL condition (standard only)</span>
                <div className="rule-builder__sql-actions">
                  <a
                    className="rule-builder__sql-link"
                    href={EXTERNAL_URLS.sqlDocs}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>SQL docs</span>
                    <IconExternalLink size={13} strokeWidth={1.5} aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    className="rule-builder__logic-btn"
                    onClick={handleFormat}
                    disabled={!query.trim()}
                  >
                    Format
                  </button>
                </div>
              </div>

              <Select
                fullWidth
                value={String(serial)}
                onChange={(e) => setSerial(Number(e.target.value))}
                disabled={isEditing}
                options={devices.map((d) => ({
                  value: String(d.serial),
                  label: `${d.name} (#${d.serial})`,
                }))}
              />

              <div className="rule-builder__sql-editor">
                <CodeMirror
                  value={query}
                  height="156px"
                  theme={ayphrCodeTheme}
                  extensions={[
                    sqlLanguage,
                    sqlLinter,
                    sqlHover,
                    tooltips({ parent: document.body }),
                    EditorView.contentAttributes.of({
                      spellcheck: 'false',
                      autocorrect: 'off',
                      autocapitalize: 'off',
                      translate: 'no',
                    }),
                    EditorView.lineWrapping,
                  ]}
                  basicSetup={{ autocompletion: true }}
                  onChange={(value) => {
                    setError(null);
                    setQuery(value);
                  }}
                />
              </div>

              {query.trim() && !queryValidation.valid ? (
                <p className="rule-builder__sql-error" role="alert">
                  <IconAlertCircle size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>{queryValidation.error}</span>
                </p>
              ) : (
                <p className="rule-builder__sql-hint">
                  Fires when this standard SQL query returns one or more rows for the latest reading.
                </p>
              )}
            </div>

            <div className="rule-builder__section">
              <div className="rule-builder__section-top">
                <span className="rule-builder__label">Deliver to</span>
                <Select
                  value={String(repeatMinutes)}
                  onChange={(e) => setRepeatMinutes(Number(e.target.value))}
                  options={REPEAT_OPTIONS}
                />
              </div>

              {integrations.length === 0 ? (
                <p className="rule-builder__trigger-sub">
                  No integrations configured yet. Add one in the Integrations sub-tab.
                </p>
              ) : (
                <div className="rule-builder__chips">
                  {integrations.map((int) => {
                    const active = integrationIds.includes(int.id);
                    return (
                      <button
                        key={int.id}
                        type="button"
                        className={`rule-builder__chip-toggle ${active ? 'rule-builder__chip-toggle--active' : ''}`}
                        onClick={() => toggleIntegration(int.id)}
                      >
                        {integrationIcon(int.provider)}
                        <span>{int.name}</span>
                        {active && <IconCheck size={13} strokeWidth={1.5} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : trigger === 'connectivity' ? (
          <>
            <div className="rule-builder__section">
              <div className="rule-builder__field">
                <span className="rule-builder__label">Device</span>
                <Select
                  fullWidth
                  value={String(serial)}
                  onChange={(e) => setSerial(Number(e.target.value))}
                  disabled={isEditing}
                  options={devices.map((d) => ({
                    value: String(d.serial),
                    label: `${d.name} (#${d.serial})`,
                  }))}
                />
              </div>

              <div className="rule-builder__field">
                <span className="rule-builder__label">Consider offline after</span>
                <Select
                  fullWidth
                  value={String(offlineThresholdMinutes)}
                  onChange={(e) => setOfflineThresholdMinutes(Number(e.target.value))}
                  options={OFFLINE_THRESHOLD_OPTIONS}
                />
              </div>

              <div className="rule-builder__field">
                <span className="rule-builder__label">Notifications</span>
                <Checkbox
                  label="Notify when device goes offline"
                  checked={notifyOffline}
                  onChange={(e) => setNotifyOffline(e.target.checked)}
                />
                <Checkbox
                  label="Notify when device returns online after an offline alert"
                  checked={notifyOnline}
                  onChange={(e) => setNotifyOnline(e.target.checked)}
                />
                <Checkbox
                  label="Repeat notification while device stays offline"
                  checked={repeatWhileOffline}
                  onChange={(e) => setRepeatWhileOffline(e.target.checked)}
                />
              </div>
              <p className="rule-builder__sql-hint">
                Back-online alerts only send when an offline alert was sent for that outage. Devices that have never uploaded telemetry are ignored.
              </p>
            </div>

            <div className="rule-builder__section">
              <div className="rule-builder__section-top">
                <span className="rule-builder__label">Deliver to</span>
                {repeatWhileOffline && (
                  <Select
                    value={String(repeatMinutes)}
                    onChange={(e) => setRepeatMinutes(Number(e.target.value))}
                    options={REPEAT_OPTIONS}
                  />
                )}
              </div>

              {integrations.length === 0 ? (
                <p className="rule-builder__trigger-sub">
                  No integrations configured yet. Add one in the Integrations sub-tab.
                </p>
              ) : (
                <div className="rule-builder__chips">
                  {integrations.map((int) => {
                    const active = integrationIds.includes(int.id);
                    return (
                      <button
                        key={int.id}
                        type="button"
                        className={`rule-builder__chip-toggle ${active ? 'rule-builder__chip-toggle--active' : ''}`}
                        onClick={() => toggleIntegration(int.id)}
                      >
                        {integrationIcon(int.provider)}
                        <span>{int.name}</span>
                        {active && <IconCheck size={13} strokeWidth={1.5} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="rule-builder__section">
            <div className="rule-builder__field">
              <label className="rule-builder__label" htmlFor="rule-builder-prompt">
                Prompt
              </label>
              <textarea
                id="rule-builder-prompt"
                className="rule-builder__textarea"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Summarize overnight temperature & humidity anomalies across all sensors..."
                maxLength={2000}
              />
            </div>

            <div className="rule-builder__row-2">
              <div className="rule-builder__field">
                <span className="rule-builder__label">Schedule</span>
                <Select
                  fullWidth
                  value={String(irisInterval)}
                  onChange={(e) => setIrisInterval(Number(e.target.value) as AssistantAutomationInterval)}
                  options={IRIS_INTERVAL_OPTIONS}
                />
              </div>
              <div className="rule-builder__field">
                <span className="rule-builder__label">Delivery</span>
                <Select
                  fullWidth
                  value={irisDelivery}
                  onChange={(e) => setIrisDelivery(e.target.value as AssistantAutomationDelivery)}
                  options={IRIS_DELIVERY_OPTIONS}
                />
              </div>
            </div>
          </div>
        )}

        <div className="rule-builder__footer">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleSubmit()}
            disabled={
              saving
              || (trigger === 'threshold' && !queryValidation.valid)
              || (trigger === 'connectivity' && !notifyOffline && !notifyOnline)
            }
          >
            {saving ? 'Saving…' : isEditing ? 'Save' : 'Create'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
