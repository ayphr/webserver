import { setupMetricsServer, setupServer } from './api/server';
import { disconnect } from './lib/db';
import { getRedis, closeRedis, waitForRedisReady } from './lib/redis';
import { createLogger } from './lib/logger';
import { API_PORT, assertValidEnvironment, METRICS_PORT, REDIS_URL } from './env';
import { startServerLifecycle } from './lib/serverLifecycle';
import { startRealtimeBridge } from './lib/realtimeBridge';
import { startMqttBroker } from './lib/mqttBroker';

const log = createLogger('server');
const envValidation = assertValidEnvironment();
for (const warning of envValidation.warnings) {
  log.warn({}, warning);
}

if (REDIS_URL) {
  if (getRedis()) {
    log.info({}, 'redis cache enabled');
  } else {
    log.warn({}, 'redis unavailable at startup; running without cache');
  }
} else {
  log.warn({}, 'REDIS_URL not set; caching and distributed rate limits disabled');
}

const httpServer = setupServer(API_PORT, () => log.info({ port: API_PORT }, 'API server listening'));
const metricsServer = setupMetricsServer(METRICS_PORT, () => log.info({ port: METRICS_PORT }, 'metrics server listening'));
const mqttBrokerPromise = startMqttBroker().catch((error) => {
  log.error({ error }, 'failed to start MQTT broker');
  return null;
});

const stopRealtimeBridge = startRealtimeBridge();
let stopServerLifecycle = () => {};
void waitForRedisReady(5_000).then(() => {
  if (!shuttingDown) {
    stopServerLifecycle = startServerLifecycle();
  }
});

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;

  log.info({ signal }, 'shutting down');

  stopServerLifecycle();
  await stopRealtimeBridge();
  const mqttBroker = await mqttBrokerPromise;
  if (mqttBroker) await mqttBroker.stop();
  await httpServer.stop();
  await metricsServer.stop();
  await closeRedis();
  await disconnect();

  process.exit(0);
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
