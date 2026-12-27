import type { CustomMetricDefinition, VirtualDeviceMqttInfo } from '@common';
import { API_BASE_URL } from '../../lib/api';

function getApiBaseUrl(): string {
  return API_BASE_URL.replace(/\/+$/, '');
}

function getFallbackMqttHost(): string {
  try {
    return new URL(getApiBaseUrl()).hostname;
  } catch {
    return 'api.ayphr.com';
  }
}

export function buildSnippets(
  serial: number,
  apiKey: string,
  mqtt: VirtualDeviceMqttInfo,
  customMetrics: CustomMetricDefinition[],
) {
  const ingestUrl = `${getApiBaseUrl()}/api/v1/ingest`;
  const samplePayloadObj: Record<string, number> = {
    temperature: 22.4,
    humidity: 54.2,
  };
  for (const m of customMetrics.slice(0, 2)) {
    samplePayloadObj[m.key] = 420;
  }
  const sampleJson = JSON.stringify(samplePayloadObj, null, 2);
  const compactJson = JSON.stringify(samplePayloadObj);

  const curl = `curl -X POST "${ingestUrl}" \\
  -H "Authorization: Bearer ${apiKey}" \\
  -H "Content-Type: application/json" \\
  -d '${compactJson}'`;

  const python = `import requests

url = "${ingestUrl}"
headers = {"Authorization": "Bearer ${apiKey}"}
payload = ${sampleJson}

resp = requests.post(url, json=payload, headers=headers, timeout=10)
print(resp.status_code, resp.json())`;

  const mqttHost = mqtt.host || getFallbackMqttHost();
  const tlsFlag = mqtt.tls ? ' --capath /etc/ssl/certs' : '';
  const mqttScheme = mqtt.tls ? 'mqtts' : 'mqtt';
  const macNote = mqtt.tls
    ? '\n# On macOS, replace --capath /etc/ssl/certs with --cafile /etc/ssl/cert.pem'
    : '';
  const mqttSnippet = `# Endpoint: ${mqttScheme}://${mqttHost}:${mqtt.port}
# Topic:    ${mqtt.topic}
# Username: ${serial}
# Password: ${apiKey}${macNote}

mosquitto_pub -h ${mqttHost} -p ${mqtt.port}${tlsFlag} \\
  -u "${serial}" \\
  -P "${apiKey}" \\
  -t "${mqtt.topic}" \\
  -m '${compactJson}'`;

  return { curl, python, mqtt: mqttSnippet };
}
