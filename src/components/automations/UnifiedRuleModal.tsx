import { useEffect, useState } from 'react';
import {
  IconBrandDiscord,
  IconBrandSlack,
  IconCheck,
  IconGauge,
  IconPlugConnected,
  IconSparkles,
  IconTrash,
} from '@tabler/icons-react';
import {
  ALERT_METRIC_META,
  ALERT_METRICS,
  ASSISTANT_AUTOMATION_DELIVERIES,
  ASSISTANT_AUTOMATION_INTERVALS,
  operatorNeedsTolerance,
  type AlertCondition,
  type AlertLogic,
  type AlertMetric,
  type AlertOperator,
  type AssistantAutomation,
  type AssistantAutomationDelivery,
  type AssistantAutomationInterval,
  type Device,
  type DeviceAlert,
  type Integration,
} from '@common';
import { Button, Input, Modal, Select } from '../common';

export type RuleModalTarget =
  | { kind: 'create' }
  | { kind: 'edit-alert'; alert: DeviceAlert }
  | { kind: 'edit-iris'; automation: AssistantAutomation }
  | null;

type TriggerSource = 'threshold' | 'iris';

const METRIC_OPTIONS: { value: AlertMetric; label: string }[] = ALERT_METRICS.map((m) => ({
  value: m,
  label: `${ALERT_METRIC_META[m].label} (${ALERT_METRIC_META[m].unit})`,
}));

const OPERATOR_OPTIONS: { value: AlertOperator; label: string }[] = [
  { value: 'gt', label: 'above (>)' },
  { value: 'lt', label: 'below (<)' },
  { value: 'eq', label: 'equals (=)' },
  { value: 'neq', label: 'not equals (≠)' },
  { value: 'within_abs', label: 'within (± amount)' },
  { value: 'outside_abs', label: 'not within (± amount)' },
  { value: 'within_pct', label: 'within (± %)' },
  { value: 'outside_pct', label: 'not within (± %)' },
];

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

function unitForMetric(metric: AlertMetric): string {
  return ALERT_METRIC_META[metric].unit;
}

function integrationIcon(provider: Integration['provider']) {
  if (provider === 'discord') return <IconBrandDiscord size={14} strokeWidth={1.5} />;
  if (provider === 'slack') return <IconBrandSlack size={14} strokeWidth={1.5} />;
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
  onSaveAlert: (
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
  ) => Promise<void>;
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

  // Threshold state
  const [serial, setSerial] = useState<number>(devices[0]?.serial ?? 0);
  const [logic, setLogic] = useState<AlertLogic>('and');
  const [conditions, setConditions] = useState<AlertCondition[]>([
    { metric: 'temperature', operator: 'gt', value: 30 },
  ]);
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
      setTrigger('threshold');
      setName(target.alert.name);
      setSerial(target.alert.serial);
      setLogic(target.alert.logic);
      setConditions(target.alert.conditions.map((c) => ({ ...c })));
      setIntegrationIds([...target.alert.integrationIds]);
      setRepeatMinutes(target.alert.repeatIntervalMinutes);
    } else if (target.kind === 'edit-iris') {
      setTrigger('iris');
      setName(target.automation.title);
      setPrompt(target.automation.prompt);
      setIrisInterval(target.automation.intervalMinutes);
      setIrisDelivery(target.automation.delivery);
    } else {
      setTrigger(canUseAlertsAndWebhooks && devices.length > 0 ? 'threshold' : 'iris');
      setName('');
      setSerial(devices[0]?.serial ?? 0);
      setLogic('and');
      setConditions([{ metric: 'temperature', operator: 'gt', value: 30 }]);
      setIntegrationIds(integrations.filter((i) => i.enabled).slice(0, 1).map((i) => i.id));
      setRepeatMinutes(15);
      setPrompt('');
      setIrisInterval(1440);
      setIrisDelivery('push');
    }
  }, [target, devices, integrations, canUseAlertsAndWebhooks]);

  if (!target) return null;

  const isEditing = target.kind !== 'create';

  const toggleIntegration = (id: string) => {
    setIntegrationIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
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
      if (
        conditions.length === 0 ||
        conditions.some(
          (c) =>
            !Number.isFinite(c.value) ||
            (operatorNeedsTolerance(c.operator) && (!Number.isFinite(c.tolerance) || (c.tolerance ?? 0) < 0)),
        )
      ) {
        setError('Enter valid numeric values for all conditions.');
        return;
      }
      setSaving(true);
      try {
        await onSaveAlert(
          serial,
          {
            name: name.trim(),
            logic,
            conditions,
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
            placeholder={trigger === 'threshold' ? 'e.g. Server Rack Overheat' : 'e.g. Morning Greenhouse Digest'}
            maxLength={trigger === 'threshold' ? 64 : 100}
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
                <span className="rule-builder__label">Conditions</span>
                <div className="rule-builder__logic-toggle" role="group" aria-label="Condition matching logic">
                  <button
                    type="button"
                    aria-pressed={logic === 'and'}
                    className={`rule-builder__logic-btn ${logic === 'and' ? 'rule-builder__logic-btn--active' : ''}`}
                    onClick={() => setLogic('and')}
                  >
                    All match
                  </button>
                  <button
                    type="button"
                    aria-pressed={logic === 'or'}
                    className={`rule-builder__logic-btn ${logic === 'or' ? 'rule-builder__logic-btn--active' : ''}`}
                    onClick={() => setLogic('or')}
                  >
                    Any matches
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

              {conditions.map((cond, idx) => {
                const needsTol = operatorNeedsTolerance(cond.operator);
                const isPct = cond.operator === 'within_pct' || cond.operator === 'outside_pct';
                return (
                  <div key={idx} className="rule-builder__cond-block">
                    <div className="rule-builder__cond-row">
                      <Select
                        fullWidth
                        horizontalScroll
                        value={cond.metric}
                        onChange={(e) =>
                          setConditions((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, metric: e.target.value as AlertMetric } : c)),
                          )
                        }
                        options={METRIC_OPTIONS}
                      />
                      <Select
                        fullWidth
                        horizontalScroll
                        value={cond.operator}
                        onChange={(e) => {
                          const nextOp = e.target.value as AlertOperator;
                          setConditions((prev) =>
                            prev.map((c, i) =>
                              i === idx
                                ? {
                                    ...c,
                                    operator: nextOp,
                                    tolerance: operatorNeedsTolerance(nextOp) ? (c.tolerance ?? 2) : undefined,
                                  }
                                : c,
                            ),
                          );
                        }}
                        options={OPERATOR_OPTIONS}
                      />
                      <div className="rule-builder__value-wrap">
                        <input
                          type="number"
                          step="any"
                          aria-label="Target value"
                          className="rule-builder__value-input"
                          value={Number.isFinite(cond.value) ? cond.value : ''}
                          onChange={(e) => {
                            const num = e.target.value === '' ? Number.NaN : Number(e.target.value);
                            setConditions((prev) =>
                              prev.map((c, i) => (i === idx ? { ...c, value: num } : c)),
                            );
                          }}
                        />
                        <span className="rule-builder__unit">{unitForMetric(cond.metric)}</span>
                      </div>
                      <button
                        type="button"
                        className="automations-panel__icon-btn"
                        aria-label="Remove condition"
                        disabled={conditions.length <= 1}
                        onClick={() => setConditions((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <IconTrash size={14} strokeWidth={1.5} />
                      </button>
                    </div>
                    {needsTol && (
                      <div className="rule-builder__cond-tol-row">
                        <span className="rule-builder__tol-label">Tolerance (±)</span>
                        <div className="rule-builder__value-wrap">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            aria-label="Tolerance value"
                            className="rule-builder__value-input"
                            value={Number.isFinite(cond.tolerance) ? cond.tolerance : ''}
                            onChange={(e) => {
                              const num = e.target.value === '' ? Number.NaN : Number(e.target.value);
                              setConditions((prev) =>
                                prev.map((c, i) => (i === idx ? { ...c, tolerance: num } : c)),
                              );
                            }}
                          />
                          <span className="rule-builder__unit">{isPct ? '%' : unitForMetric(cond.metric)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {conditions.length < 6 && (
                <button
                  type="button"
                  className="rule-builder__add-cond"
                  onClick={() =>
                    setConditions((prev) => [
                      ...prev,
                      { metric: 'humidity', operator: 'gt', value: 65 },
                    ])
                  }
                >
                  + Add condition (max 6)
                </button>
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
          <Button variant="primary" onClick={() => void handleSubmit()} disabled={saving}>
            {saving ? 'Saving…' : isEditing ? 'Save' : 'Create'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
