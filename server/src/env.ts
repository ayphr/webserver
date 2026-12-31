import { BILLING_INTERVALS, SUBSCRIPTION_TIERS } from '@common';
import type { BillingInterval, SubscriptionTier } from '@common';

export type EnvSource = Record<string, string | undefined>;

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export type NodeEnvironment = 'development' | 'production' | 'test';

function envNumber(name: string, fallback: number, source: EnvSource = Bun.env): number {
  const raw = source[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`Invalid numeric env ${name}: ${raw}`);
  return value;
}

function parseLogLevel(raw: string | undefined): LogLevel {
  if (!raw) return 'debug';
  if ((LOG_LEVELS as readonly string[]).includes(raw)) return raw as LogLevel;
  throw new Error(`Invalid env LOG_LEVEL: ${raw} (expected ${LOG_LEVELS.join(', ')})`);
}

function parseNodeEnvironment(raw: string | undefined): NodeEnvironment {
  if (!raw) return 'development';
  if (raw === 'development' || raw === 'production' || raw === 'test') return raw;
  throw new Error(`Invalid env NODE_ENV: ${raw} (expected development, production, or test)`);
}

export const NODE_ENV = parseNodeEnvironment(Bun.env.NODE_ENV);
export const LOG_LEVEL = parseLogLevel(Bun.env.LOG_LEVEL || (NODE_ENV === 'production' ? 'info' : 'debug'));

export const MONGO_URI = Bun.env.MONGO_URI || 'mongodb://localhost:27017';
export const MONGO_DB_NAME = Bun.env.MONGO_DB_NAME || 'ayphr';
export const MONGO_MAX_POOL_SIZE = envNumber('MONGO_MAX_POOL_SIZE', 100);

export const REDIS_URL = Bun.env.REDIS_URL || '';
export const GCS_BUCKET = Bun.env.GCS_BUCKET || '';
export const GCS_PROJECT_ID = Bun.env.GCS_PROJECT_ID || '';
export const GCS_CLIENT_EMAIL = Bun.env.GCS_CLIENT_EMAIL || '';
export const GCS_PRIVATE_KEY = (Bun.env.GCS_PRIVATE_KEY || '').replace(/\\n/g, '\n');

export const TRUST_PROXY = Bun.env.TRUST_PROXY === 'true';

export const DATA_POINTS_COLLECTION = 'data_points';
export const USERS_COLLECTION = 'users';
export const EMAIL_CODES_COLLECTION = 'email_codes';
export const SMS_CODES_COLLECTION = 'sms_codes';
export const SMS_USAGE_COLLECTION = 'sms_usage';
export const PUNISHMENTS_COLLECTION = 'punishments';
export const DEVICES_COLLECTION = 'devices';
export const DEVICE_PAIRINGS_COLLECTION = 'device_pairings';
export const SESSIONS_COLLECTION = 'sessions';
export const BROWSER_JARS_COLLECTION = 'browser_jars';
export const STRIPE_EVENTS_COLLECTION = 'stripe_events';
export const AVATARS_COLLECTION = 'avatars';
export const DOMAIN_VERIFICATIONS_COLLECTION = 'domain_verifications';
export const LOCATIONS_COLLECTION = 'locations';
export const SAVED_FORECASTS_COLLECTION = 'saved_forecasts';
export const SAVED_QUERIES_COLLECTION = 'saved_queries';
export const FORECAST_PRESETS_COLLECTION = 'forecast_presets';
export const FORECAST_RULES_COLLECTION = 'forecast_threshold_rules';
export const INTEGRATIONS_COLLECTION = 'integrations';
export const ALERTS_COLLECTION = 'device_alerts';
export const DEVICE_TOKENS_COLLECTION = 'device_tokens';
export const DEVICE_LOGS_COLLECTION = 'device_logs';
/** Device activity logs are kept for one month; enforced by a MongoDB TTL index. */
export const DEVICE_LOG_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const NOTIFICATIONS_COLLECTION = 'notifications';
export const NOTIFICATION_PREFERENCES_COLLECTION = 'notification_preferences';
export const PUSH_SUBSCRIPTIONS_COLLECTION = 'push_subscriptions';
export const ASSISTANT_STATES_COLLECTION = 'assistant_states';
export const ASSISTANT_ATTACHMENTS_COLLECTION = 'assistant_attachments';
export const ASSISTANT_MEMORIES_COLLECTION = 'assistant_memories';
export const ASSISTANT_AUTOMATIONS_COLLECTION = 'assistant_automations';
export const AUTOMATED_REPORTS_COLLECTION = 'automated_reports';
export const TEAMS_COLLECTION = 'teams';
export const TEAM_INVITES_COLLECTION = 'team_invites';
export const TEAM_AUDIT_LOGS_COLLECTION = 'team_audit_logs';
export const TEAM_MONTHLY_STATS_COLLECTION = 'team_monthly_stats';
/** Team audit history is kept for three months; enforced by a MongoDB TTL index. */
export const TEAM_AUDIT_LOG_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;
export const CREDIT_TRANSACTIONS_COLLECTION = 'credit_transactions';
export const APPEALS_COLLECTION = 'appeals';
export const SUPPORT_TICKETS_COLLECTION = 'support_tickets';
export const SUPPORT_TICKET_MESSAGES_COLLECTION = 'support_ticket_messages';
export const SUPPORT_TICKET_ATTACHMENTS_COLLECTION = 'support_ticket_attachments';
export const SUPPORT_COUNTERS_COLLECTION = 'support_counters';
export const RATE_LIMITS_COLLECTION = 'rate_limits';
export const PASSKEYS_COLLECTION = 'passkeys';
export const WEBAUTHN_CHALLENGES_COLLECTION = 'webauthn_challenges';
export const POLICIES_COLLECTION = 'policies';
export const POLICY_REVISIONS_COLLECTION = 'policy_revisions';
export const FEATURE_FLAG_POLICIES_COLLECTION = 'feature_flag_policies';
export const FEATURE_FLAG_STATE_COLLECTION = 'feature_flag_state';
export const FEATURE_FLAG_AUDIT_COLLECTION = 'feature_flag_audit';
export const GRAPH_ANNOTATIONS_COLLECTION = 'graph_annotations';
export const OAUTH_CLIENTS_COLLECTION = 'oauth_clients';
export const OAUTH_AUTH_CODES_COLLECTION = 'oauth_auth_codes';
export const OAUTH_GRANTS_COLLECTION = 'oauth_grants';

export const API_PORT = envNumber('API_PORT', 7233);
export const METRICS_PORT = envNumber('METRICS_PORT', 7234);

export const WORKER_QUEUES_ENABLED = Bun.env.WORKER_QUEUES_ENABLED === 'true';
export const WORKER_METRICS_PORT = envNumber('WORKER_METRICS_PORT', 7235);
export const WORKER_POLL_INTERVAL_MS = envNumber('WORKER_POLL_INTERVAL_MS', 1_000);
export const WORKER_CONCURRENCY = envNumber('WORKER_CONCURRENCY', 4);

export const MQTT_ENABLED = Bun.env.MQTT_ENABLED !== 'false';
export const MQTT_HOST = Bun.env.MQTT_HOST?.trim() || '0.0.0.0';
export const MQTT_PORT = envNumber('MQTT_PORT', 1883);
export const MQTT_PUBLIC_HOST = Bun.env.MQTT_PUBLIC_HOST?.trim() || '';
export const MQTT_PUBLIC_TLS = Bun.env.MQTT_PUBLIC_TLS === 'true';
export const MQTT_PUBLIC_PORT = envNumber('MQTT_PUBLIC_PORT', MQTT_PUBLIC_TLS ? 8883 : MQTT_PORT);
export const MQTT_TLS_ACME_PATH = Bun.env.MQTT_TLS_ACME_PATH?.trim() || '';
export const MQTT_TLS_DOMAIN = Bun.env.MQTT_TLS_DOMAIN?.trim() || MQTT_PUBLIC_HOST;
export const MQTT_TLS_CERT_PATH = Bun.env.MQTT_TLS_CERT_PATH?.trim() || '';
export const MQTT_TLS_KEY_PATH = Bun.env.MQTT_TLS_KEY_PATH?.trim() || '';

export const PAIRING_CODE_TTL_MINUTES = envNumber('PAIRING_CODE_TTL_MINUTES', 5);
export const PAIRING_CODE_TTL_MS = PAIRING_CODE_TTL_MINUTES * 60 * 1000;

export const CORS_ALLOWED_ORIGINS = (Bun.env.CORS_ALLOWED_ORIGINS || 'https://ayphr.com,https://www.ayphr.com')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export const STRIPE_SECRET_KEY = Bun.env.STRIPE_SECRET_KEY || '';
export const STRIPE_WEBHOOK_SECRET = Bun.env.STRIPE_WEBHOOK_SECRET || '';
export const STRIPE_ADDITIONAL_CREDITS_PRICE_ID = Bun.env.STRIPE_ADDITIONAL_CREDITS_PRICE_ID || '';
export const STRIPE_EXTRA_USER_PRICE_ID = Bun.env.STRIPE_EXTRA_USER_PRICE_ID || '';
export const STRIPE_EXTRA_USER_YEARLY_PRICE_ID = Bun.env.STRIPE_EXTRA_USER_YEARLY_PRICE_ID || '';

export const RESEND_API_KEY = Bun.env.RESEND_API_KEY || '';
export const RESEND_FROM_EMAIL = Bun.env.RESEND_FROM_EMAIL || 'Ayphr <noreply@ayphr.com>';

/** API key used for every Iris response. */
export const GEMINI_API_KEY = Bun.env.GEMINI_API_KEY || '';

/** Web Push VAPID keys. All three are required before subscriptions are accepted. */
export const VAPID_PUBLIC_KEY = Bun.env.VAPID_PUBLIC_KEY || '';
export const VAPID_PRIVATE_KEY = Bun.env.VAPID_PRIVATE_KEY || '';
export const VAPID_SUBJECT = Bun.env.VAPID_SUBJECT || '';

export const EMAIL_CODE_TTL_MINUTES = envNumber('EMAIL_CODE_TTL_MINUTES', 10);
export const EMAIL_CODE_TTL_MS = EMAIL_CODE_TTL_MINUTES * 60 * 1000;

export const SMS_CODE_TTL_MINUTES = envNumber('SMS_CODE_TTL_MINUTES', 10);
export const SMS_CODE_TTL_MS = SMS_CODE_TTL_MINUTES * 60 * 1000;

export const MOBILE_MESSAGE_USER = Bun.env.MOBILE_MESSAGE_USER || '';
export const MOBILE_MESSAGE_PASS = Bun.env.MOBILE_MESSAGE_PASS || '';
export const MOBILE_MESSAGE_SENDER = Bun.env.MOBILE_MESSAGE_SENDER || '';

export const STRIPE_TRIAL_DAYS = envNumber('STRIPE_TRIAL_DAYS', 7);

export const POLICY_PUBLISH_SECRET = Bun.env.POLICY_PUBLISH_SECRET || '';
export const POLICY_PUBLISH_MAX_AGE_MS = envNumber('POLICY_PUBLISH_MAX_AGE_MS', 5 * 60 * 1000);

export const CLIENT_URL = (Bun.env.CLIENT_URL || 'https://ayphr.com').replace(/\/+$/, '');

export type WebAuthnConfig = {
  rpName: string;
  rpId: string;
  origins: string[];
};

function urlHostname(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname || null;
  } catch {
    return null;
  }
}

function urlOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

function splitOrigins(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function resolveWebAuthnConfig(source: EnvSource = Bun.env): WebAuthnConfig {
  let nodeEnv: NodeEnvironment = 'development';
  try {
    nodeEnv = parseNodeEnvironment(source.NODE_ENV);
  } catch {
    // validateEnvironment reports the invalid NODE_ENV separately.
  }

  const rpName = source.WEBAUTHN_RP_NAME?.trim() || 'Ayphr';
  const explicitRpId = source.WEBAUTHN_RP_ID?.trim() || '';
  const clientUrl = (source.CLIENT_URL || '').trim().replace(/\/+$/, '');
  const explicitOrigins = splitOrigins(source.WEBAUTHN_ORIGIN);

  const rpId = explicitRpId
    || (nodeEnv === 'production' ? (urlHostname(clientUrl) || '') : 'localhost');

  const origins = explicitOrigins.length > 0
    ? explicitOrigins
    : nodeEnv === 'production'
      ? [...new Set([clientUrl, ...splitOrigins(source.CORS_ALLOWED_ORIGINS)]
        .map(urlOrigin)
        .filter((origin): origin is string => origin !== null))]
      : ['http://localhost:5173', 'http://127.0.0.1:5173'];

  return { rpName, rpId, origins };
}

const WEBAUTHN_CONFIG = resolveWebAuthnConfig();
export const WEBAUTHN_RP_NAME = WEBAUTHN_CONFIG.rpName;
export const WEBAUTHN_RP_ID = WEBAUTHN_CONFIG.rpId;
export const WEBAUTHN_ORIGINS = WEBAUTHN_CONFIG.origins;

export type StripePriceTierConfig = { tier: SubscriptionTier; interval: BillingInterval };

/** Lenient runtime parser; strict validation happens at startup via validateEnvironment(). */
function parseStripePriceTiers(raw: string | undefined): Record<string, StripePriceTierConfig> {
  return Object.fromEntries(
    (raw || '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const [priceId = '', tier = '', interval = 'month'] = entry.split(':').map((part) => part.trim());
        return [priceId, { tier, interval }] as const;
      })
      .filter(([priceId, config]) => Boolean(priceId) && Boolean(config.tier)),
  ) as Record<string, StripePriceTierConfig>;
}

export const STRIPE_PRICE_TIERS = parseStripePriceTiers(Bun.env.STRIPE_PRICE_TIERS);

export type EnvironmentValidation = {
  errors: string[];
  warnings: string[];
};

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function validPositiveInteger(value: string | undefined): boolean {
  return value !== undefined && value !== '' && Number.isInteger(Number(value)) && Number(value) > 0;
}

/**
 * Validates configuration without mutating process state. Throwing fields that
 * are parsed at import time are checked here too so startup can report every
 * problem in one pass.
 */
export function validateEnvironment(source: EnvSource = Bun.env): EnvironmentValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  const checkLogLevel = () => {
    try {
      parseLogLevel(source.LOG_LEVEL);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  };
  const checkNodeEnvironment = () => {
    try {
      parseNodeEnvironment(source.NODE_ENV);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  };
  const checkPort = (name: string, fallback: number) => {
    try {
      const port = envNumber(name, fallback, source);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        errors.push(`Invalid env ${name}: ${source[name]} (expected an integer from 1 to 65535)`);
      }
      return port;
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      return fallback;
    }
  };
  const checkPositiveInteger = (name: string) => {
    if (source[name] !== undefined && source[name] !== '' && !validPositiveInteger(source[name])) {
      errors.push(`Invalid env ${name}: ${source[name]} (expected a positive integer)`);
    }
  };
  const checkUrl = (name: string, protocols: readonly string[]) => {
    const raw = source[name];
    if (!raw) return;
    try {
      const url = new URL(raw);
      if (!protocols.includes(url.protocol)) {
        errors.push(`Invalid env ${name}: ${raw} (expected ${protocols.join(' or ')} URL)`);
      }
    } catch {
      errors.push(`Invalid env ${name}: ${raw} (expected a valid URL)`);
    }
  };

  checkLogLevel();
  checkNodeEnvironment();

  const apiPort = checkPort('API_PORT', 7233);
  const metricsPort = checkPort('METRICS_PORT', 7234);
  if (apiPort === metricsPort) {
    errors.push('API_PORT and METRICS_PORT must be different');
  }

  if (source.MQTT_ENABLED !== undefined && source.MQTT_ENABLED !== '' && source.MQTT_ENABLED !== 'true' && source.MQTT_ENABLED !== 'false') {
    errors.push(`Invalid env MQTT_ENABLED: ${source.MQTT_ENABLED} (expected true or false)`);
  }
  if (source.MQTT_PUBLIC_TLS !== undefined && source.MQTT_PUBLIC_TLS !== '' && source.MQTT_PUBLIC_TLS !== 'true' && source.MQTT_PUBLIC_TLS !== 'false') {
    errors.push(`Invalid env MQTT_PUBLIC_TLS: ${source.MQTT_PUBLIC_TLS} (expected true or false)`);
  }
  const mqttPort = checkPort('MQTT_PORT', 1883);
  if (source.MQTT_ENABLED !== 'false' && (mqttPort === apiPort || mqttPort === metricsPort)) {
    errors.push('MQTT_PORT must be different from API_PORT and METRICS_PORT');
  }
  if (source.MQTT_PUBLIC_PORT !== undefined && source.MQTT_PUBLIC_PORT !== '') {
    checkPort('MQTT_PUBLIC_PORT', source.MQTT_PUBLIC_TLS === 'true' ? 8883 : mqttPort);
  }
  const mqttTlsCert = source.MQTT_TLS_CERT_PATH?.trim() || '';
  const mqttTlsKey = source.MQTT_TLS_KEY_PATH?.trim() || '';
  if ((mqttTlsCert || mqttTlsKey) && (!mqttTlsCert || !mqttTlsKey)) {
    errors.push('MQTT_TLS_CERT_PATH and MQTT_TLS_KEY_PATH must both be set when using PEM files');
  }
  if (source.MQTT_TLS_ACME_PATH?.trim() && !(source.MQTT_TLS_DOMAIN?.trim() || source.MQTT_PUBLIC_HOST?.trim())) {
    errors.push('MQTT_TLS_DOMAIN or MQTT_PUBLIC_HOST must be set when MQTT_TLS_ACME_PATH is configured');
  }

  for (const name of ['MONGO_MAX_POOL_SIZE', 'PAIRING_CODE_TTL_MINUTES', 'EMAIL_CODE_TTL_MINUTES', 'SMS_CODE_TTL_MINUTES', 'STRIPE_TRIAL_DAYS']) {
    checkPositiveInteger(name);
  }

  checkUrl('MONGO_URI', ['mongodb:', 'mongodb+srv:']);
  checkUrl('REDIS_URL', ['redis:', 'rediss:']);
  checkUrl('CLIENT_URL', ['http:', 'https:']);

  if (source.TRUST_PROXY !== undefined && source.TRUST_PROXY !== '' && source.TRUST_PROXY !== 'true' && source.TRUST_PROXY !== 'false') {
    errors.push(`Invalid env TRUST_PROXY: ${source.TRUST_PROXY} (expected true or false)`);
  }

  const origins = (source.CORS_ALLOWED_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean);
  for (const origin of origins) {
    if (!isHttpUrl(origin)) {
      errors.push(`Invalid env CORS_ALLOWED_ORIGINS entry: ${origin} (expected an absolute http(s) origin)`);
    }
  }

  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = source;
  if ((publicKey || privateKey) && (!publicKey || !privateKey || !subject)) {
    errors.push('VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT must all be set to enable web push');
  }
  if (subject && !(subject.startsWith('mailto:') || isHttpUrl(subject))) {
    errors.push('Invalid env VAPID_SUBJECT (expected a mailto: address or an https:// URL)');
  }

  const seenPriceIds = new Set<string>();
  for (const entry of (source.STRIPE_PRICE_TIERS || '').split(',').map((item) => item.trim()).filter(Boolean)) {
    const parts = entry.split(':').map((part) => part.trim());
    const [priceId, tier, interval = 'month'] = parts;
    if (parts.length < 2 || parts.length > 3 || !priceId || !tier) {
      errors.push(`Invalid env STRIPE_PRICE_TIERS entry: ${entry} (expected price_id:tier[:interval])`);
      continue;
    }
    if (!(SUBSCRIPTION_TIERS as readonly string[]).includes(tier)) {
      errors.push(`Invalid env STRIPE_PRICE_TIERS tier "${tier}" in ${entry} (expected ${SUBSCRIPTION_TIERS.join(', ')})`);
    }
    if (!(BILLING_INTERVALS as readonly string[]).includes(interval)) {
      errors.push(`Invalid env STRIPE_PRICE_TIERS interval "${interval}" in ${entry} (expected ${BILLING_INTERVALS.join(', ')})`);
    }
    if (seenPriceIds.has(priceId)) {
      errors.push(`Duplicate env STRIPE_PRICE_TIERS price ID: ${priceId}`);
    }
    seenPriceIds.add(priceId);
  }

  let envNodeEnv: NodeEnvironment;
  try {
    envNodeEnv = parseNodeEnvironment(source.NODE_ENV);
  } catch {
    envNodeEnv = 'development';
  }

  const gcsVars = [
    ['GCS_BUCKET', source.GCS_BUCKET],
    ['GCS_PROJECT_ID', source.GCS_PROJECT_ID],
    ['GCS_CLIENT_EMAIL', source.GCS_CLIENT_EMAIL],
    ['GCS_PRIVATE_KEY', source.GCS_PRIVATE_KEY],
  ] as const;
  const missingGcs = gcsVars.filter(([, value]) => !value).map(([name]) => name);
  if (missingGcs.length > 0) {
    const message = `GCS object storage env missing: ${missingGcs.join(', ')}; avatars/attachments require GCS`;
    if (envNodeEnv === 'production') errors.push(message);
    else warnings.push(message);
  }

  const webAuthn = resolveWebAuthnConfig(source);
  if (source.WEBAUTHN_RP_ID) {
    const rpId = source.WEBAUTHN_RP_ID.trim();
    const validHostname = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(rpId);
    if (!validHostname || /[/:?#\s]/.test(rpId)) {
      errors.push(`Invalid env WEBAUTHN_RP_ID: ${source.WEBAUTHN_RP_ID} (expected a hostname without scheme, port, or path)`);
    }
  }

  if (source.WEBAUTHN_ORIGIN) {
    for (const origin of splitOrigins(source.WEBAUTHN_ORIGIN)) {
      let url: URL | null;
      try {
        url = new URL(origin);
      } catch {
        url = null;
      }
      if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin !== origin) {
        errors.push(`Invalid env WEBAUTHN_ORIGIN entry: ${origin} (expected an absolute http(s) origin)`);
      }
    }
  }

  for (const origin of webAuthn.origins) {
    const host = urlHostname(origin);
    if (!host) continue;
    // Local development uses the localhost RP ID with loopback IP origins.
    const loopbackDev = webAuthn.rpId === 'localhost' && (host === '127.0.0.1' || host === '[::1]');
    if (loopbackDev) continue;
    if (host !== webAuthn.rpId && !host.endsWith(`.${webAuthn.rpId}`)) {
      errors.push(`Invalid env WEBAUTHN_ORIGIN origin ${origin}: host ${host} is not ${webAuthn.rpId} or a subdomain`);
    }
  }

  if (!webAuthn.rpId) {
    warnings.push('WEBAUTHN_RP_ID is not set and CLIENT_URL has no hostname; passkeys are disabled');
  }
  if (webAuthn.origins.length === 0) {
    warnings.push('No WebAuthn origins resolved; passkeys are disabled');
  }

  const smsVars = [
    ['MOBILE_MESSAGE_USER', source.MOBILE_MESSAGE_USER],
    ['MOBILE_MESSAGE_PASS', source.MOBILE_MESSAGE_PASS],
    ['MOBILE_MESSAGE_SENDER', source.MOBILE_MESSAGE_SENDER],
  ] as const;
  const setSmsVars = smsVars.filter(([, value]) => Boolean(value));
  if (setSmsVars.length > 0 && setSmsVars.length < smsVars.length) {
    errors.push('MOBILE_MESSAGE_USER, MOBILE_MESSAGE_PASS, and MOBILE_MESSAGE_SENDER must all be set to enable SMS alerting');
  } else if (setSmsVars.length === 0) {
    warnings.push('MOBILE_MESSAGE_USER/PASS/SENDER not set; SMS alerting is disabled');
  }

  for (const [name, value] of Object.entries({
    STRIPE_SECRET_KEY: source.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: source.STRIPE_WEBHOOK_SECRET,
    RESEND_API_KEY: source.RESEND_API_KEY,
    GEMINI_API_KEY: source.GEMINI_API_KEY,
    REDIS_URL: source.REDIS_URL,
    STRIPE_PRICE_TIERS: source.STRIPE_PRICE_TIERS,
  })) {
    if (!value) warnings.push(`${name} is not set; related features are disabled`);
  }

  return { errors, warnings };
}

export function assertValidEnvironment(source: EnvSource = Bun.env): EnvironmentValidation {
  const result = validateEnvironment(source);
  if (result.errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n- ${result.errors.join('\n- ')}`);
  }
  return result;
}
