import { useState } from 'react';
import {
  IconCheck,
  IconCopy,
  IconKey,
  IconPlus,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import {
  MAX_CUSTOM_METRICS_PER_DEVICE,
  type CustomMetricDefinition,
  type Device,
  type Location,
  type VirtualDeviceMqttInfo,
} from '@common';
import { api } from '../../lib/api';
import { Button, Input, Select } from '../common';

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

export function buildSnippets(
  serial: number,
  apiKey: string,
  mqtt: VirtualDeviceMqttInfo,
  customMetrics: CustomMetricDefinition[],
) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://ayphr.com';
  const samplePayloadObj: Record<string, number> = {
    temperature: 22.4,
    humidity: 54.2,
  };
  for (const m of customMetrics.slice(0, 2)) {
    samplePayloadObj[m.key] = 420;
  }
  const sampleJson = JSON.stringify(samplePayloadObj, null, 2);
  const compactJson = JSON.stringify(samplePayloadObj);

  const curl = `curl -X POST "${origin}/api/v1/ingest" \\
  -H "Authorization: Bearer ${apiKey}" \\
  -H "Content-Type: application/json" \\
  -d '${compactJson}'`;

  const python = `import requests

url = "${origin}/api/v1/ingest"
headers = {"Authorization": "Bearer ${apiKey}"}
payload = ${sampleJson}

resp = requests.post(url, json=payload, headers=headers, timeout=10)
print(resp.status_code, resp.json())`;

  const tlsFlag = mqtt.tls ? ' --tls' : '';
  const mqttScheme = mqtt.tls ? 'mqtts' : 'mqtt';
  const mqttSnippet = `# Endpoint: ${mqttScheme}://${mqtt.host}:${mqtt.port}
# Topic:    ${mqtt.topic}
# Username: ${serial}
# Password: ${apiKey}

mosquitto_pub -h ${mqtt.host} -p ${mqtt.port}${tlsFlag} \\
  -u "${serial}" \\
  -P "${apiKey}" \\
  -t "${mqtt.topic}" \\
  -m '${compactJson}'`;

  return { curl, python, mqtt: mqttSnippet };
}

export function VirtualDeviceModal({ isOpen, onClose, locations, onCreated }: Readonly<Props>) {
  const [name, setName] = useState('');
  const [locationId, setLocationId] = useState('');
  const [metrics, setMetrics] = useState<CustomMetricDefinition[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedState | null>(null);
  const [snippetTab, setSnippetTab] = useState<SnippetTab>('curl');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  if (!isOpen) return null;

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

  const handleCreate = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Enter a name for the virtual device.');
      return;
    }

    const cleanedMetrics = metrics
      .map((m) => ({
        key: m.key.trim(),
        ...(m.label?.trim() ? { label: m.label.trim() } : {}),
        ...(m.unit?.trim() ? { unit: m.unit.trim() } : {}),
      }))
      .filter((m) => m.key.length > 0);

    setIsSubmitting(true);
    setError(null);
    try {
      const res = await api.devices.createVirtual({
        name: trimmedName,
        ...(locationId ? { locationId } : {}),
        ...(cleanedMetrics.length > 0 ? { customMetrics: cleanedMetrics } : {}),
      });
      setCreated(res);
      onCreated(res.device);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create virtual device.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const snippets = created
    ? buildSnippets(created.device.serial, created.apiKey, created.mqtt, created.device.customMetrics ?? [])
    : null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="virtual-device-modal-title">
      <div
        className="modal-surface"
        style={{ maxWidth: 620, width: '100%', padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconKey aria-hidden="true" size={18} strokeWidth={1.75} />
            <h3 id="virtual-device-modal-title" style={{ margin: 0, fontSize: 17 }}>
              {created ? 'Virtual device created' : 'New virtual device'}
            </h3>
          </div>
          <button
            type="button"
            className="devices__fullscreen-btn"
            onClick={resetAndClose}
            aria-label="Close modal"
          >
            <IconX aria-hidden="true" size={16} strokeWidth={1.75} />
          </button>
        </div>

        {error && (
          <div className="devices__error" role="alert">
            <span>{error}</span>
          </div>
        )}

        {!created ? (
          <>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
              Stream readings from any script, server, or sensor using a dedicated API key over HTTP or MQTT.
            </p>

            <label className="devices__field">
              <span className="devices__field-label">Device name</span>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Warehouse CO2 feed"
                maxLength={64}
                autoFocus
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

            <div className="devices__field" style={{ gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="devices__field-label">Custom metrics (optional)</span>
                <Button
                  variant="secondary"
                  onClick={addMetricRow}
                  disabled={metrics.length >= MAX_CUSTOM_METRICS_PER_DEVICE}
                >
                  <IconPlus aria-hidden="true" size={14} strokeWidth={2} />
                  Add metric
                </Button>
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Built-in fields (temperature, humidity, airPressure) work automatically. New numeric keys sent in payloads are also discovered automatically (up to {MAX_CUSTOM_METRICS_PER_DEVICE}).
              </span>
              {metrics.map((row, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.2fr 0.8fr auto', gap: 8 }}>
                  <Input
                    value={row.key}
                    onChange={(e) => updateMetricRow(idx, { key: e.target.value })}
                    placeholder="key (e.g. co2)"
                    aria-label="Metric key"
                  />
                  <Input
                    value={row.label ?? ''}
                    onChange={(e) => updateMetricRow(idx, { label: e.target.value })}
                    placeholder="Label (optional)"
                    aria-label="Metric label"
                  />
                  <Input
                    value={row.unit ?? ''}
                    onChange={(e) => updateMetricRow(idx, { unit: e.target.value })}
                    placeholder="Unit (ppm)"
                    aria-label="Metric unit"
                  />
                  <Button
                    variant="secondary"
                    onClick={() => removeMetricRow(idx)}
                    aria-label="Remove metric"
                  >
                    <IconTrash aria-hidden="true" size={14} strokeWidth={1.75} />
                  </Button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <Button variant="secondary" onClick={resetAndClose}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void handleCreate()} isLoading={isSubmitting}>
                Create virtual device
              </Button>
            </div>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
              Copy this API key now — for security, it will only be shown once. You can rotate it anytime in device settings.
            </p>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Input
                value={created.apiKey}
                readOnly
                aria-label="Virtual device API key"
                style={{ fontFamily: 'var(--font-mono, monospace)', fontSize: 13 }}
              />
              <Button variant="secondary" onClick={() => void handleCopy('key', created.apiKey)}>
                {copiedField === 'key' ? <IconCheck aria-hidden="true" size={15} /> : <IconCopy aria-hidden="true" size={15} />}
                {copiedField === 'key' ? 'Copied' : 'Copy'}
              </Button>
            </div>

            <div className="devices__mode-selector" role="tablist" aria-label="Integration snippet format" style={{ alignSelf: 'flex-start' }}>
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

            <div style={{ position: 'relative' }}>
              <pre
                style={{
                  margin: 0,
                  padding: 12,
                  borderRadius: 8,
                  background: 'var(--bg-subtle, rgba(255,255,255,0.04))',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 12,
                  lineHeight: 1.5,
                  overflowX: 'auto',
                  fontFamily: 'var(--font-mono, monospace)',
                }}
              >
                {snippets?.[snippetTab]}
              </pre>
              <button
                type="button"
                className="devices__control-btn"
                style={{ position: 'absolute', top: 8, right: 8, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                onClick={() => snippets && void handleCopy(snippetTab, snippets[snippetTab])}
              >
                {copiedField === snippetTab ? <IconCheck aria-hidden="true" size={13} /> : <IconCopy aria-hidden="true" size={13} />}
                {copiedField === snippetTab ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button variant="primary" onClick={resetAndClose}>
                Done
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
