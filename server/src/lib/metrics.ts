import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

export const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: 'ayphr_' });

const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30];
const COUNT_BUCKETS = [1, 10, 50, 100, 500, 1000, 5000, 10000];
const RESPONSE_SIZE_BUCKETS = [100, 500, 1000, 5000, 10_000, 50_000, 100_000, 500_000, 1_000_000, 5_000_000];
const TEMPERATURE_BUCKETS = [-30, -20, -10, 0, 5, 10, 15, 18, 20, 22, 25, 30, 35, 40, 50];
const HUMIDITY_BUCKETS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 99, 100];
const PRESSURE_BUCKETS = [900, 950, 975, 990, 1000, 1010, 1013, 1020, 1030, 1050, 1100];

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

export const httpRequestsTotal = new Counter({
  name: 'ayphr_http_requests_total',
  help: 'Total HTTP requests handled by the server.',
  labelNames: ['method', 'route', 'status'],
  registers: [registry],
});

export const httpRequestDuration = new Histogram({
  name: 'ayphr_http_request_duration_seconds',
  help: 'HTTP request duration in seconds.',
  labelNames: ['method', 'route'],
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

export const httpRequestsInFlight = new Gauge({
  name: 'ayphr_http_requests_in_flight',
  help: 'HTTP requests currently being processed.',
  registers: [registry],
});

export const httpResponseSize = new Histogram({
  name: 'ayphr_http_response_size_bytes',
  help: 'HTTP response body size in bytes, when a Content-Length is provided.',
  labelNames: ['method', 'route'],
  buckets: RESPONSE_SIZE_BUCKETS,
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Devices / telemetry
// ---------------------------------------------------------------------------

export const activeDevices = new Gauge({
  name: 'ayphr_active_devices',
  help: 'Devices that uploaded data in the last 24 hours.',
  registers: [registry],
});

function getOrCreateGauge(name: string, help: string): Gauge {
  const existing = registry.getSingleMetric(name);
  if (existing) return existing as Gauge;
  return new Gauge({ name, help, registers: [registry] });
}

export const processOpenFds = getOrCreateGauge(
  'ayphr_process_open_fds',
  'Open file descriptors for the process.',
);

export const processMaxFds = getOrCreateGauge(
  'ayphr_process_max_fds',
  'Maximum file descriptors allowed for the process.',
);

export const processVirtualMemoryBytes = getOrCreateGauge(
  'ayphr_process_virtual_memory_bytes',
  'Virtual memory size of the process in bytes.',
);

export const totalDevices = new Gauge({
  name: 'ayphr_devices_total',
  help: 'Total registered devices.',
  registers: [registry],
});

export const devicesRegisteredTotal = new Counter({
  name: 'ayphr_devices_registered_total',
  help: 'Devices that completed their first upload and were registered.',
  registers: [registry],
});

export const deviceClaimsTotal = new Counter({
  name: 'ayphr_device_claims_total',
  help: 'Device pairing claim lifecycle events (created, claimed).',
  labelNames: ['event'],
  registers: [registry],
});

export const telemetryRecordsAcceptedTotal = new Counter({
  name: 'ayphr_telemetry_records_accepted_total',
  help: 'Data points accepted from authenticated device uploads.',
  registers: [registry],
});

export const telemetryRecordsPersistedTotal = new Counter({
  name: 'ayphr_telemetry_records_persisted_total',
  help: 'Data points written to the database.',
  registers: [registry],
});

export const telemetryUploadBatchSize = new Histogram({
  name: 'ayphr_telemetry_upload_batch_size',
  help: 'Number of data points per device upload.',
  buckets: COUNT_BUCKETS,
  registers: [registry],
});

export const telemetryUploadDuration = new Histogram({
  name: 'ayphr_telemetry_upload_duration_seconds',
  help: 'Time taken to persist a device upload.',
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

export const telemetryUploadErrorsTotal = new Counter({
  name: 'ayphr_telemetry_upload_errors_total',
  help: 'Device uploads that failed to persist.',
  registers: [registry],
});

export const telemetryTemperature = new Histogram({
  name: 'ayphr_telemetry_temperature_celsius',
  help: 'Observed device temperature readings in degrees Celsius.',
  buckets: TEMPERATURE_BUCKETS,
  registers: [registry],
});

export const telemetryHumidity = new Histogram({
  name: 'ayphr_telemetry_humidity_percent',
  help: 'Observed device relative humidity readings in percent.',
  buckets: HUMIDITY_BUCKETS,
  registers: [registry],
});

export const telemetryAirPressure = new Histogram({
  name: 'ayphr_telemetry_air_pressure_hpa',
  help: 'Observed device air pressure readings in hectopascals.',
  buckets: PRESSURE_BUCKETS,
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Accounts, auth and rate limiting
// ---------------------------------------------------------------------------

export const totalUsers = new Gauge({
  name: 'ayphr_users_total',
  help: 'Total registered user accounts.',
  registers: [registry],
});

export const userRegistrationsByCountry = new Counter({
  name: 'ayphr_user_registrations_by_country_total',
  help: 'User registrations grouped by ISO 3166-1 alpha-2 country code.',
  labelNames: ['country'],
  registers: [registry],
});

export const authEventsTotal = new Counter({
  name: 'ayphr_auth_events_total',
  help: 'Authentication and account lifecycle events.',
  labelNames: ['event', 'result'],
  registers: [registry],
});

export const sessionsTotal = new Counter({
  name: 'ayphr_sessions_total',
  help: 'Session lifecycle events (created, logout, revoked, revoked_all).',
  labelNames: ['event'],
  registers: [registry],
});

export const rateLimitChecksTotal = new Counter({
  name: 'ayphr_rate_limit_checks_total',
  help: 'Rate limit decisions by limiter and outcome.',
  labelNames: ['limiter', 'result'],
  registers: [registry],
});

export const rateLimitBackendTotal = new Counter({
  name: 'ayphr_rate_limit_backend_total',
  help: 'Rate limit checks by limiter and storage backend.',
  labelNames: ['limiter', 'backend'],
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Staff / moderation
// ---------------------------------------------------------------------------

export const staffActionsTotal = new Counter({
  name: 'ayphr_staff_actions_total',
  help: 'Staff-initiated administrative actions.',
  labelNames: ['action'],
  registers: [registry],
});

export const punishmentsTotal = new Counter({
  name: 'ayphr_punishments_total',
  help: 'Punishments issued and lifted, by type and action.',
  labelNames: ['type', 'action'],
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export const profileUpdatesTotal = new Counter({
  name: 'ayphr_profile_updates_total',
  help: 'Profile field updates by field group.',
  labelNames: ['field'],
  registers: [registry],
});

export const avatarEventsTotal = new Counter({
  name: 'ayphr_avatar_events_total',
  help: 'Avatar upload and deletion events.',
  labelNames: ['event'],
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Billing / Stripe
// ---------------------------------------------------------------------------

export const stripeWebhookEventsTotal = new Counter({
  name: 'ayphr_stripe_webhook_events_total',
  help: 'Stripe webhook events received, by Stripe event type.',
  labelNames: ['type'],
  registers: [registry],
});

export const stripeWebhookErrorsTotal = new Counter({
  name: 'ayphr_stripe_webhook_errors_total',
  help: 'Stripe webhook events that failed to verify or process.',
  labelNames: ['type'],
  registers: [registry],
});

export const subscriptionEventsTotal = new Counter({
  name: 'ayphr_subscription_events_total',
  help: 'Subscription lifecycle events by event and result.',
  labelNames: ['event', 'result'],
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Storage / cache
// ---------------------------------------------------------------------------

export const mongoOperationsTotal = new Counter({
  name: 'ayphr_mongo_operations_total',
  help: 'MongoDB operations issued by the application.',
  labelNames: ['operation', 'collection'],
  registers: [registry],
});

export const cacheOperationsTotal = new Counter({
  name: 'ayphr_cache_operations_total',
  help: 'Redis cache operations by result (hit, miss, set, del, error).',
  labelNames: ['cache', 'result'],
  registers: [registry],
});

export const backgroundTaskRunsTotal = new Counter({
  name: 'ayphr_background_task_runs_total',
  help: 'Background task executions by task and result.',
  labelNames: ['task', 'result'],
  registers: [registry],
});

export const backgroundTaskFailuresTotal = new Counter({
  name: 'ayphr_background_task_failures_total',
  help: 'Background task failures by task.',
  labelNames: ['task'],
  registers: [registry],
});

export const backgroundTaskInFlight = new Gauge({
  name: 'ayphr_background_tasks_in_flight',
  help: 'Background tasks currently running.',
  labelNames: ['task'],
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Job queues & workers
// ---------------------------------------------------------------------------

export const jobQueueDepth = new Gauge({
  name: 'ayphr_job_queue_depth',
  help: 'Jobs waiting in Redis queue (pending/delayed).',
  labelNames: ['queue'],
  registers: [registry],
});

export const jobQueueDlqDepth = new Gauge({
  name: 'ayphr_job_queue_dlq_depth',
  help: 'Jobs currently in the dead-letter queue.',
  labelNames: ['queue'],
  registers: [registry],
});

export const jobInFlight = new Gauge({
  name: 'ayphr_job_in_flight',
  help: 'Jobs currently leased and being processed by workers.',
  labelNames: ['queue'],
  registers: [registry],
});

export const jobEnqueuedTotal = new Counter({
  name: 'ayphr_job_enqueued_total',
  help: 'Jobs enqueued to Redis queues by result (enqueued, deduplicated, error).',
  labelNames: ['queue', 'result'],
  registers: [registry],
});

export const jobProcessedTotal = new Counter({
  name: 'ayphr_job_processed_total',
  help: 'Jobs processed by workers by result (success, retry, dlq).',
  labelNames: ['queue', 'result'],
  registers: [registry],
});

export const jobDurationSeconds = new Histogram({
  name: 'ayphr_job_duration_seconds',
  help: 'Job execution duration in seconds.',
  labelNames: ['queue', 'result'],
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function recordMongoOperation(operation: string, collection: string, count = 1) {
  mongoOperationsTotal.inc({ operation, collection }, count);
}

export function setActiveDevices(count: number) {
  activeDevices.set(count);
}

export function setProcessOpenFds(count: number) {
  processOpenFds.set(count);
}

export function setProcessMaxFds(count: number) {
  processMaxFds.set(count);
}

export function setProcessVirtualMemoryBytes(bytes: number) {
  processVirtualMemoryBytes.set(bytes);
}

export function setTotalDevices(count: number) {
  totalDevices.set(count);
}

export function setTotalUsers(count: number) {
  totalUsers.set(count);
}

/** Records the sensor distribution of every accepted upload batch. */
export function observeTelemetryValues(
  points: ReadonlyArray<{ temperature: number | null; humidity: number | null; airPressure: number | null }>,
) {
  for (const point of points) {
    if (typeof point.temperature === 'number' && Number.isFinite(point.temperature)) {
      telemetryTemperature.observe(point.temperature);
    }
    if (typeof point.humidity === 'number' && Number.isFinite(point.humidity)) {
      telemetryHumidity.observe(point.humidity);
    }
    if (typeof point.airPressure === 'number' && Number.isFinite(point.airPressure)) {
      telemetryAirPressure.observe(point.airPressure);
    }
  }
}

export async function metricsText(): Promise<string> {
  return registry.metrics();
}

// ---------------------------------------------------------------------------
// Assistant
// ---------------------------------------------------------------------------

export const assistantStreamsTotal = new Counter({
  name: 'ayphr_assistant_streams_total',
  help: 'Total assistant streams started.',
  labelNames: ['mode', 'variant', 'result'],
  registers: [registry],
});

export const assistantStreamDuration = new Histogram({
  name: 'ayphr_assistant_stream_duration_seconds',
  help: 'Assistant stream duration in seconds.',
  labelNames: ['mode', 'variant'],
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

export const assistantStreamTokensTotal = new Counter({
  name: 'ayphr_assistant_stream_tokens_total',
  help: 'Total tokens streamed by the assistant.',
  labelNames: ['variant'],
  registers: [registry],
});

export const assistantMessagesTotal = new Counter({
  name: 'ayphr_assistant_messages_total',
  help: 'Total assistant messages persisted.',
  labelNames: ['role'],
  registers: [registry],
});

export const assistantFeedbackTotal = new Counter({
  name: 'ayphr_assistant_feedback_total',
  help: 'Assistant message feedback counts.',
  labelNames: ['feedback'],
  registers: [registry],
});

export const assistantToolCallsTotal = new Counter({
  name: 'ayphr_assistant_tool_calls_total',
  help: 'Assistant tool calls by name and status.',
  labelNames: ['name', 'status'],
  registers: [registry],
});

export const assistantThinkingStepsTotal = new Counter({
  name: 'ayphr_assistant_thinking_steps_total',
  help: 'Assistant thinking steps by status.',
  labelNames: ['status'],
  registers: [registry],
});

export const assistantStreamErrorsTotal = new Counter({
  name: 'ayphr_assistant_stream_errors_total',
  help: 'Assistant stream errors by code.',
  labelNames: ['code'],
  registers: [registry],
});

export const assistantWebsocketEventsTotal = new Counter({
  name: 'ayphr_assistant_websocket_events_total',
  help: 'Assistant websocket events.',
  labelNames: ['event', 'result'],
  registers: [registry],
});

export const assistantActiveStreams = new Gauge({
  name: 'ayphr_assistant_active_streams',
  help: 'Currently active assistant streams.',
  registers: [registry],
});

export const assistantRateLimitedTotal = new Counter({
  name: 'ayphr_assistant_rate_limited_total',
  help: 'Assistant requests rejected by rate limiting.',
  labelNames: ['limiter'],
  registers: [registry],
});

export const assistantResumeTotal = new Counter({
  name: 'ayphr_assistant_resume_total',
  help: 'Assistant chat context resumes, by source.',
  labelNames: ['result'],
  registers: [registry],
});

export const assistantSafetyEventsTotal = new Counter({
  name: 'ayphr_assistant_safety_events_total',
  help: 'Assistant safety/moderation events by category and source.',
  labelNames: ['category', 'source'],
  registers: [registry],
});

export const assistantContextTokens = new Gauge({
  name: 'ayphr_assistant_context_tokens',
  help: 'Estimated context tokens used on the most recent assistant request.',
  labelNames: ['variant'],
  registers: [registry],
});

export const assistantContextCompactionsTotal = new Counter({
  name: 'ayphr_assistant_context_compactions_total',
  help: 'Assistant context compactions by variant and trigger.',
  labelNames: ['variant', 'trigger'],
  registers: [registry],
});
