import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import { Aedes, type AuthenticateError, type Client, type PublishPacket, type Subscription } from 'aedes';
import {
  MQTT_ENABLED,
  MQTT_HOST,
  MQTT_PORT,
  MQTT_TLS_ACME_PATH,
  MQTT_TLS_CERT_PATH,
  MQTT_TLS_DOMAIN,
  MQTT_TLS_KEY_PATH,
} from '../env';
import { createLogger } from './logger';
import { hashToken } from './tokens';
import { getDeviceBySerial, getDeviceTokenByHash } from './db';
import { parseIngestReadings } from './deviceValidation';
import { uploadDeviceTelemetry } from './deviceUploadService';
import { getMqttTopicForSerial } from './virtualDeviceService';
import { queueDeviceLog } from './deviceLogService';

const log = createLogger('mqtt');

const TOPIC_REGEX = /^ayphr\/devices\/(\d+)\/telemetry$/;
const CERT_RELOAD_DEBOUNCE_MS = 1_000;
const CERT_POLL_INTERVAL_MS = 6 * 60 * 60 * 1_000; // 6h fallback if fs.watch misses atomic replace

type ClientAuth = {
  serial: number;
  apiKey: string;
  teamId: string;
};

export type TlsCredentials = {
  cert: Buffer;
  key: Buffer;
};

export type MqttBrokerHandle = {
  stop: () => Promise<void>;
  port: number;
  tls: boolean;
};

type TraefikAcmeCertificate = {
  domain?: {
    main?: string;
    sans?: string[];
  };
  certificate?: string;
  key?: string;
};

type TraefikAcmeResolver = {
  Certificates?: TraefikAcmeCertificate[] | null;
};

function matchesDomain(pattern: string, target: string): boolean {
  const p = pattern.trim().toLowerCase();
  const t = target.trim().toLowerCase();
  if (!p || !t) return false;
  if (p === t) return true;
  if (p.startsWith('*.')) {
    const suffix = p.slice(1); // ".example.com"
    if (t.endsWith(suffix)) {
      const prefix = t.slice(0, t.length - suffix.length);
      return prefix.length > 0 && !prefix.includes('.');
    }
  }
  return false;
}

/**
 * Extracts a certificate + private key matching `domain` from Traefik's
 * `acme.json` file (searching every configured cert resolver).
 */
export function extractCertFromAcmeJson(acmeRaw: string, domain: string): TlsCredentials | null {
  const parsed = JSON.parse(acmeRaw) as Record<string, TraefikAcmeResolver>;
  if (!parsed || typeof parsed !== 'object') return null;

  for (const resolver of Object.values(parsed)) {
    const certs = resolver?.Certificates;
    if (!Array.isArray(certs)) continue;

    for (const entry of certs) {
      const main = entry.domain?.main;
      const sans = Array.isArray(entry.domain?.sans) ? entry.domain.sans : [];
      const matches =
        (typeof main === 'string' && matchesDomain(main, domain)) ||
        sans.some((san) => typeof san === 'string' && matchesDomain(san, domain));

      if (!matches || !entry.certificate || !entry.key) continue;

      return {
        cert: Buffer.from(entry.certificate, 'base64'),
        key: Buffer.from(entry.key, 'base64'),
      };
    }
  }

  return null;
}

function loadTlsCredentials(options: {
  acmePath: string;
  domain: string;
  certPath: string;
  keyPath: string;
}): { credentials: TlsCredentials; watchPaths: string[]; source: 'acme' | 'pem' } | null {
  if (options.acmePath) {
    const raw = fs.readFileSync(options.acmePath, 'utf8');
    const credentials = extractCertFromAcmeJson(raw, options.domain);
    if (!credentials) {
      throw new Error(
        `No certificate found for "${options.domain}" in ${options.acmePath}. ` +
          'Ensure the domain is configured with HTTPS in Dokploy and Traefik has issued its certificate.',
      );
    }
    return { credentials, watchPaths: [options.acmePath], source: 'acme' };
  }

  if (options.certPath && options.keyPath) {
    const credentials: TlsCredentials = {
      cert: fs.readFileSync(options.certPath),
      key: fs.readFileSync(options.keyPath),
    };
    return { credentials, watchPaths: [options.certPath, options.keyPath], source: 'pem' };
  }

  return null;
}

/**
 * Starts the embedded Aedes MQTT broker.
 *
 * TLS priority:
 * 1. `MQTT_TLS_ACME_PATH` + `MQTT_TLS_DOMAIN` (or `MQTT_PUBLIC_HOST`): reads &
 *    hot-reloads the cert Traefik stores in `acme.json` (zero extra containers).
 * 2. `MQTT_TLS_CERT_PATH` + `MQTT_TLS_KEY_PATH`: reads & hot-reloads PEM files.
 * 3. Neither set: plain TCP (for local development or an external proxy).
 */
export async function startMqttBroker(
  options: {
    host?: string;
    port?: number;
    acmePath?: string;
    tlsDomain?: string;
    certPath?: string;
    keyPath?: string;
  } = {},
): Promise<MqttBrokerHandle | null> {
  if (!MQTT_ENABLED) {
    log.info({}, 'MQTT broker disabled via MQTT_ENABLED=false');
    return null;
  }

  const host = options.host ?? MQTT_HOST;
  const port = options.port ?? MQTT_PORT;
  const tlsConfig = {
    acmePath: options.acmePath ?? MQTT_TLS_ACME_PATH,
    domain: options.tlsDomain ?? MQTT_TLS_DOMAIN,
    certPath: options.certPath ?? MQTT_TLS_CERT_PATH,
    keyPath: options.keyPath ?? MQTT_TLS_KEY_PATH,
  };

  const clientAuth = new WeakMap<Client, ClientAuth>();
  const aedes = await Aedes.createBroker();

  aedes.authenticate = async (
    client: Client,
    username: string | undefined,
    password: Uint8Array | undefined,
    callback: (error: AuthenticateError | null, success: boolean | null) => void,
  ) => {
    try {
      const apiKey = password ? Buffer.from(password).toString('utf8').trim() : '';
      if (!apiKey) {
        const err = new Error('Missing API key') as AuthenticateError;
        err.returnCode = 4; // Bad username or password
        return callback(err, false);
      }

      const tokenHash = hashToken(apiKey);
      const tokenRecord = await getDeviceTokenByHash(tokenHash);
      if (!tokenRecord || !tokenRecord.active) {
        const err = new Error('Invalid or revoked API key') as AuthenticateError;
        err.returnCode = 4;
        return callback(err, false);
      }

      const device = await getDeviceBySerial(tokenRecord.serial);
      if (!device || device.kind !== 'virtual') {
        const err = new Error('API key does not belong to a virtual device') as AuthenticateError;
        err.returnCode = 5; // Not authorized
        return callback(err, false);
      }

      // Username may be omitted, "virtual", or the exact numeric serial.
      const trimmedUser = username?.trim() ?? '';
      if (trimmedUser && trimmedUser !== 'virtual' && trimmedUser !== String(device.serial)) {
        const err = new Error('Username does not match device serial') as AuthenticateError;
        err.returnCode = 4;
        return callback(err, false);
      }

      clientAuth.set(client, {
        serial: device.serial,
        apiKey,
        teamId: device.teamId,
      });

      callback(null, true);
    } catch (error) {
      log.error({ error }, 'MQTT authentication error');
      const err = new Error('Authentication failed') as AuthenticateError;
      err.returnCode = 3; // Server unavailable
      callback(err, false);
    }
  };

  aedes.authorizePublish = (
    client: Client | null,
    packet: PublishPacket,
    callback: (error?: Error | null) => void,
  ) => {
    if (!client) return callback(null);
    const auth = clientAuth.get(client);
    if (!auth) return callback(new Error('Not authenticated'));

    const expectedTopic = getMqttTopicForSerial(auth.serial);
    if (packet.topic !== expectedTopic) {
      queueDeviceLog({
        serial: auth.serial,
        teamId: auth.teamId,
        event: 'auth_error',
        level: 'warning',
        message: `MQTT publish rejected: unauthorized topic "${packet.topic}"`,
        details: { expectedTopic, topic: packet.topic },
      });
      return callback(new Error('Unauthorized topic'));
    }

    callback(null);
  };

  // Publish-only broker: virtual devices cannot subscribe to other topics.
  aedes.authorizeSubscribe = (
    _client: Client,
    _sub: Subscription,
    callback: (error: Error | null, subscription?: Subscription | null) => void,
  ) => {
    callback(new Error('Subscriptions are not permitted on this broker'), null);
  };

  aedes.on('publish', (packet: PublishPacket, client: Client | null) => {
    if (!client) return;
    const match = packet.topic.match(TOPIC_REGEX);
    if (!match) return;

    const auth = clientAuth.get(client);
    if (!auth) return;

    void (async () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(Buffer.from(packet.payload).toString('utf8'));
      } catch {
        queueDeviceLog({
          serial: auth.serial,
          teamId: auth.teamId,
          event: 'malformed_data',
          level: 'error',
          message: 'MQTT upload rejected: invalid JSON payload',
          details: { topic: packet.topic },
        });
        return;
      }

      const points = parseIngestReadings(parsed);
      if (!points) {
        queueDeviceLog({
          serial: auth.serial,
          teamId: auth.teamId,
          event: 'malformed_data',
          level: 'error',
          message: 'MQTT upload rejected: invalid reading schema',
          details: { topic: packet.topic },
        });
        return;
      }

      await uploadDeviceTelemetry({
        token: auth.apiKey,
        points,
        metadata: null,
        userAgent: 'mqtt',
      });
    })().catch((error) => {
      log.error({ error, serial: auth.serial }, 'failed to process MQTT telemetry');
    });
  });

  const tlsInfo = loadTlsCredentials(tlsConfig);
  const watchers: fs.FSWatcher[] = [];
  let reloadTimer: ReturnType<typeof setTimeout> | null = null;
  let pollInterval: ReturnType<typeof setInterval> | null = null;

  const server: net.Server | tls.Server = tlsInfo
    ? tls.createServer({ key: tlsInfo.credentials.key, cert: tlsInfo.credentials.cert }, aedes.handle)
    : net.createServer(aedes.handle);

  if (tlsInfo && server instanceof tls.Server) {
    let lastCertHash = `${tlsInfo.credentials.cert.length}:${tlsInfo.credentials.key.length}:${hashToken(tlsInfo.credentials.cert.toString('base64'))}`;

    const reloadCerts = () => {
      try {
        const next = loadTlsCredentials(tlsConfig);
        if (!next) return;
        const nextHash = `${next.credentials.cert.length}:${next.credentials.key.length}:${hashToken(next.credentials.cert.toString('base64'))}`;
        if (nextHash === lastCertHash) return;
        server.setSecureContext({ key: next.credentials.key, cert: next.credentials.cert });
        lastCertHash = nextHash;
        log.info({ source: next.source, domain: tlsConfig.domain || undefined }, 'Reloaded MQTT TLS certificate');
      } catch (error) {
        // Ignore transient read/parse errors while Traefik or certbot is writing the file.
        log.warn({ error }, 'Failed to reload MQTT TLS certificate; keeping previous certificate');
      }
    };

    const scheduleReload = () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(reloadCerts, CERT_RELOAD_DEBOUNCE_MS);
    };

    for (const filePath of tlsInfo.watchPaths) {
      try {
        watchers.push(fs.watch(filePath, scheduleReload));
      } catch (error) {
        log.warn({ error, filePath }, 'Could not watch MQTT TLS file; relying on periodic reload');
      }
    }

    pollInterval = setInterval(reloadCerts, CERT_POLL_INTERVAL_MS);
    pollInterval.unref?.();
  }

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      resolve();
    });
  });

  const address = server.address();
  const listeningPort = typeof address === 'object' && address ? address.port : port;
  log.info(
    { host, port: listeningPort, tls: Boolean(tlsInfo), tlsSource: tlsInfo?.source ?? 'none' },
    tlsInfo ? 'MQTT broker listening (TLS)' : 'MQTT broker listening (plain TCP)',
  );

  return {
    port: listeningPort,
    tls: Boolean(tlsInfo),
    stop: async () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      if (pollInterval) clearInterval(pollInterval);
      for (const watcher of watchers) {
        try {
          watcher.close();
        } catch {
          // Ignore watcher close errors during shutdown.
        }
      }
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      await new Promise<void>((resolve) => {
        aedes.close(() => resolve());
      });
      log.info({}, 'MQTT broker stopped');
    },
  };
}
