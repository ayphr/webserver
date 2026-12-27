import { useState } from 'react';
import {
  IconCheck,
  IconCopy,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import {
  MAX_CUSTOM_METRICS_PER_DEVICE,
  type CustomMetricDefinition,
  type Device,
  type Location,
  type VirtualDeviceMqttInfo,
} from '@common';
import { api } from '../../lib/api';
import { Button, Input, Modal, Select } from '../common';
import { buildSnippets } from './virtualDeviceSnippets';
import '../common/ModalForm.css';
import './VirtualDeviceModal.css';

type Props = {
  isOpen: boolean;
  onClose: () => void;
  locations: Location[];
  onCreated: (device: Device) => void;
};

type SnippetTab = 'curl' | 'python' | 'mqtt';

type CreatedState = {
  device: Device;
  apiKey: string;
  mqtt: VirtualDeviceMqttInfo;
};

export function VirtualDeviceModal({ isOpen, onClose, locations, onCreated }: Readonly<Props>) {
  const [name, setName] = useState('');
  const [locationId, setLocationId] = useState('');
  const [metrics, setMetrics] = useState<CustomMetricDefinition[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedState | null>(null);
  const [snippetTab, setSnippetTab] = useState<SnippetTab>('curl');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const resetAndClose = () => {
    setName('');
    setLocationId('');
    setMetrics([]);
    setError(null);
    setCreated(null);
    setSnippetTab('curl');
    setCopiedField(null);
    onClose();
  };

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      setTimeout(() => setCopiedField((prev) => (prev === label ? null : prev)), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const addMetricRow = () => {
    if (metrics.length >= MAX_CUSTOM_METRICS_PER_DEVICE) return;
    setMetrics((prev) => [...prev, { key: '', label: '', unit: '' }]);
  };

  const updateMetricRow = (index: number, patch: Partial<CustomMetricDefinition>) => {
    setMetrics((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const removeMetricRow = (index: number) => {
    setMetrics((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCreate = async (): Promise<boolean> => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Enter a name for the virtual device.');
      return false;
    }

    const cleanedMetrics = metrics
      .map((m) => ({
        key: m.key.trim(),
        ...(m.label?.trim() ? { label: m.label.trim() } : {}),
        ...(m.unit?.trim() ? { unit: m.unit.trim() } : {}),
      }))
      .filter((m) => m.key.length > 0);

    setError(null);
    try {
      const res = await api.devices.createVirtual({
        name: trimmedName,
        ...(locationId ? { locationId } : {}),
        ...(cleanedMetrics.length > 0 ? { customMetrics: cleanedMetrics } : {}),
      });
      setCreated(res);
      onCreated(res.device);
      // Keep the modal open so the user can copy the one-time API key.
      return false;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create virtual device.');
      return false;
    }
  };

  const snippets = created
    ? buildSnippets(created.device.serial, created.apiKey, created.mqtt, created.device.customMetrics ?? [])
    : null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={resetAndClose}
      size="md"
      title={created ? 'Virtual device created' : 'New virtual device'}
      showCancel={!created}
      cancelText="Cancel"
      confirmText={created ? 'Done' : 'Create virtual device'}
      confirmDisabled={!created && !name.trim()}
      onConfirm={created ? () => undefined : handleCreate}
    >
      <div className="modal-form__body">
        {error && (
          <div className="modal-form__error" role="alert">
            <span>{error}</span>
          </div>
        )}

        {!created ? (
          <>
            <p className="modal-form__hint">
              Stream readings from any script, server, or sensor using a dedicated API key over HTTP or MQTT.
            </p>

            <label className="devices__field">
              <span className="devices__field-label">Device name</span>
              <Input
                fullWidth
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Warehouse CO2 feed"
                maxLength={64}
              />
            </label>

            {locations.length > 0 && (
              <div className="devices__field">
                <span className="devices__field-label">Location</span>
                <Select
                  fullWidth
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  options={[
                    { value: '', label: 'Default location' },
                    ...locations.map((loc) => ({ value: loc.id, label: loc.name })),
                  ]}
                />
              </div>
            )}

            <div className="devices__field">
              <div className="virtual-device-modal__metrics-header">
                <span className="devices__field-label">Custom metrics (optional)</span>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={addMetricRow}
                  disabled={metrics.length >= MAX_CUSTOM_METRICS_PER_DEVICE}
                >
                  <IconPlus aria-hidden="true" size={14} strokeWidth={2} />
                  Add metric
                </Button>
              </div>
              <span className="modal-form__meta">
                Built-in fields (temperature, humidity, airPressure) work automatically. New numeric keys sent in payloads are also discovered automatically (up to {MAX_CUSTOM_METRICS_PER_DEVICE}).
              </span>
              {metrics.map((row, idx) => (
                <div key={idx} className="virtual-device-modal__metric-row">
                  <Input
                    fullWidth
                    value={row.key}
                    onChange={(e) => updateMetricRow(idx, { key: e.target.value })}
                    placeholder="key (e.g. co2)"
                    aria-label="Metric key"
                  />
                  <Input
                    fullWidth
                    value={row.label ?? ''}
                    onChange={(e) => updateMetricRow(idx, { label: e.target.value })}
                    placeholder="Label (optional)"
                    aria-label="Metric label"
                  />
                  <Input
                    fullWidth
                    value={row.unit ?? ''}
                    onChange={(e) => updateMetricRow(idx, { unit: e.target.value })}
                    placeholder="Unit (ppm)"
                    aria-label="Metric unit"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => removeMetricRow(idx)}
                    aria-label="Remove metric"
                  >
                    <IconTrash aria-hidden="true" size={14} strokeWidth={1.75} />
                  </Button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <p className="modal-form__hint">
              Copy this API key now — for security, it will only be shown once. You can rotate it anytime in device settings.
            </p>

            <div className="modal-form__row">
              <Input
                fullWidth
                value={created.apiKey}
                readOnly
                aria-label="Virtual device API key"
                className="virtual-device-modal__key-input"
              />
              <Button type="button" variant="secondary" onClick={() => void handleCopy('key', created.apiKey)}>
                {copiedField === 'key' ? <IconCheck aria-hidden="true" size={15} /> : <IconCopy aria-hidden="true" size={15} />}
                {copiedField === 'key' ? 'Copied' : 'Copy'}
              </Button>
            </div>

            <div
              className="devices__mode-selector virtual-device-modal__snippet-tabs"
              role="tablist"
              aria-label="Integration snippet format"
            >
              {(['curl', 'python', 'mqtt'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={snippetTab === tab}
                  className={`devices__control-btn ${snippetTab === tab ? 'is-active' : ''}`}
                  onClick={() => setSnippetTab(tab)}
                >
                  {tab === 'curl' ? 'cURL' : tab === 'python' ? 'Python' : 'MQTT'}
                </button>
              ))}
            </div>

            <div className="virtual-device-modal__snippet-wrap">
              <pre className="virtual-device-modal__snippet">{snippets?.[snippetTab]}</pre>
              <button
                type="button"
                className="devices__control-btn virtual-device-modal__snippet-copy"
                onClick={() => snippets && void handleCopy(snippetTab, snippets[snippetTab])}
              >
                {copiedField === snippetTab ? <IconCheck aria-hidden="true" size={13} /> : <IconCopy aria-hidden="true" size={13} />}
                {copiedField === snippetTab ? 'Copied' : 'Copy'}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
