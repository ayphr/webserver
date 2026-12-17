import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

export const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: 'ayphr_' });

const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30];
const LLM_DURATION_BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30, 60, 120];
const TTFT_BUCKETS = [0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10, 20];
const ROUNDS_BUCKETS = [1, 2, 3, 4, 5, 8, 12, 20];
const COUNT_BUCKETS = [1, 10, 50, 100, 500, 1000, 5000, 10000];
const RESPONSE_SIZE_BUCKETS = [100, 500, 1000, 5000, 10_000, 50_000, 100_000, 500_000, 1_000_000, 5_000_000];
const ATTACHMENT_BYTES_BUCKETS = [1024, 10_240, 51_200, 102_400, 512_000, 1_048_576, 5_242_880, 10_485_760, 26_214_400];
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
  points: ReadonlyArray<{ temperature: number; humidity: number; airPressure: number }>,
) {
  for (const point of points) {
    telemetryTemperature.observe(point.temperature);
    telemetryHumidity.observe(point.humidity);
    telemetryAirPressure.observe(point.airPressure);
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

export const assistantModelRequestsTotal = new Counter({
  name: 'ayphr_assistant_model_requests_total',
  help: 'Total upstream LLM model requests by model, variant, mode, and result.',
  labelNames: ['model', 'variant', 'mode', 'result'],
  registers: [registry],
});

export const assistantModelRequestDuration = new Histogram({
  name: 'ayphr_assistant_model_request_duration_seconds',
  help: 'Upstream LLM model request duration in seconds.',
  labelNames: ['model', 'variant', 'mode'],
  buckets: LLM_DURATION_BUCKETS,
  registers: [registry],
});

export const assistantModelTtft = new Histogram({
  name: 'ayphr_assistant_model_ttft_seconds',
  help: 'Time to first text delta from upstream LLM model in seconds.',
  labelNames: ['model', 'variant', 'mode'],
  buckets: TTFT_BUCKETS,
  registers: [registry],
});

export const assistantModelTokensTotal = new Counter({
  name: 'ayphr_assistant_model_tokens_total',
  help: 'Tokens reported by the upstream LLM model by model, variant, and token type.',
  labelNames: ['model', 'variant', 'type'],
  registers: [registry],
});

export const assistantStreamTtft = new Histogram({
  name: 'ayphr_assistant_stream_ttft_seconds',
  help: 'End-to-end time to first token emitted to the client in seconds.',
  labelNames: ['mode', 'variant'],
  buckets: TTFT_BUCKETS,
  registers: [registry],
});

export const assistantStreamRounds = new Histogram({
  name: 'ayphr_assistant_stream_rounds',
  help: 'Number of model/tool continuation rounds per assistant stream.',
  labelNames: ['mode', 'variant'],
  buckets: ROUNDS_BUCKETS,
  registers: [registry],
});

export const assistantStreamCancellationsTotal = new Counter({
  name: 'ayphr_assistant_stream_cancellations_total',
  help: 'Assistant streams cancelled by reason.',
  labelNames: ['reason'],
  registers: [registry],
});

export const assistantToolDuration = new Histogram({
  name: 'ayphr_assistant_tool_duration_seconds',
  help: 'Assistant tool execution duration in seconds.',
  labelNames: ['name', 'status'],
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

export const assistantToolPermissionsTotal = new Counter({
  name: 'ayphr_assistant_tool_permissions_total',
  help: 'Assistant tool permission prompts and decisions.',
  labelNames: ['name', 'decision'],
  registers: [registry],
});

export const assistantUserQuestionsTotal = new Counter({
  name: 'ayphr_assistant_user_questions_total',
  help: 'Assistant interactive user questions by outcome.',
  labelNames: ['outcome'],
  registers: [registry],
});

export const assistantChatsTotal = new Counter({
  name: 'ayphr_assistant_chats_total',
  help: 'Assistant chat lifecycle events (created, deleted, title_generated, state_synced).',
  labelNames: ['event'],
  registers: [registry],
});

export const assistantMemoriesOperationsTotal = new Counter({
  name: 'ayphr_assistant_memories_operations_total',
  help: 'Assistant memory operations by operation and result.',
  labelNames: ['operation', 'result'],
  registers: [registry],
});

export const assistantAttachmentsTotal = new Counter({
  name: 'ayphr_assistant_attachments_total',
  help: 'Assistant attachment operations by operation and category/result.',
  labelNames: ['operation', 'result'],
  registers: [registry],
});

export const assistantAttachmentBytes = new Histogram({
  name: 'ayphr_assistant_attachment_bytes',
  help: 'Size of uploaded assistant attachments in bytes.',
  buckets: ATTACHMENT_BYTES_BUCKETS,
  registers: [registry],
});

export const assistantAutomationsEventsTotal = new Counter({
  name: 'ayphr_assistant_automations_events_total',
  help: 'Assistant automation configuration events (created, updated, deleted, triggered).',
  labelNames: ['event', 'delivery'],
  registers: [registry],
});

export const assistantAutomationRunsTotal = new Counter({
  name: 'ayphr_assistant_automation_runs_total',
  help: 'Assistant automation executions by trigger and result.',
  labelNames: ['trigger', 'result'],
  registers: [registry],
});

export const assistantAutomationDuration = new Histogram({
  name: 'ayphr_assistant_automation_duration_seconds',
  help: 'Assistant automation execution duration in seconds.',
  labelNames: ['result'],
  buckets: LLM_DURATION_BUCKETS,
  registers: [registry],
});

export const assistantAutomationRecoveryTotal = new Counter({
  name: 'ayphr_assistant_automation_recovery_total',
  help: 'Assistant automation empty-summary recovery attempts by outcome.',
  labelNames: ['outcome'],
  registers: [registry],
});

export const assistantSuggestionsTotal = new Counter({
  name: 'ayphr_assistant_suggestions_total',
  help: 'Assistant prompt suggestion requests by outcome.',
  labelNames: ['result'],
  registers: [registry],
});

export const assistantSuggestionDuration = new Histogram({
  name: 'ayphr_assistant_suggestion_duration_seconds',
  help: 'Assistant prompt suggestion generation duration in seconds.',
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

export const assistantCreditsTotal = new Counter({
  name: 'ayphr_assistant_credits_total',
  help: 'Assistant credit accounting events (reserved, settled, settlement_failed).',
  labelNames: ['event', 'source'],
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Credits, Billing & Teams
// ---------------------------------------------------------------------------

export const creditsOperationsTotal = new Counter({
  name: 'ayphr_credits_operations_total',
  help: 'Credit ledger operations by type, reason, and result.',
  labelNames: ['type', 'reason', 'result'],
  registers: [registry],
});

export const creditsAmountTotal = new Counter({
  name: 'ayphr_credits_amount_total',
  help: 'Total credit units processed by operation type and reason.',
  labelNames: ['type', 'reason'],
  registers: [registry],
});

export const teamEventsTotal = new Counter({
  name: 'ayphr_team_events_total',
  help: 'Team lifecycle, membership, invite, and audit events.',
  labelNames: ['event', 'result'],
  registers: [registry],
});

export const teamBillingSyncTotal = new Counter({
  name: 'ayphr_team_billing_sync_total',
  help: 'Team billing synchronization runs by result.',
  labelNames: ['result'],
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Alerts, Notifications, Push & Email
// ---------------------------------------------------------------------------

export const alertRulesEventsTotal = new Counter({
  name: 'ayphr_alert_rules_events_total',
  help: 'Alert rule management events (created, updated, deleted, test_sent).',
  labelNames: ['event'],
  registers: [registry],
});

export const alertEvaluationsTotal = new Counter({
  name: 'ayphr_alert_evaluations_total',
  help: 'Device alert rule evaluations by outcome.',
  labelNames: ['result'],
  registers: [registry],
});

export const alertEvaluationDuration = new Histogram({
  name: 'ayphr_alert_evaluation_duration_seconds',
  help: 'Time taken to evaluate alert rules for a device upload.',
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

export const alertNotificationsTotal = new Counter({
  name: 'ayphr_alert_notifications_total',
  help: 'Alert notification deliveries by channel and result.',
  labelNames: ['channel', 'result'],
  registers: [registry],
});

export const notificationsTotal = new Counter({
  name: 'ayphr_notifications_total',
  help: 'User notifications dispatched by type, channel, and result.',
  labelNames: ['type', 'channel', 'result'],
  registers: [registry],
});

export const pushDeliveriesTotal = new Counter({
  name: 'ayphr_push_deliveries_total',
  help: 'Web Push notification delivery outcomes.',
  labelNames: ['result'],
  registers: [registry],
});

export const emailDeliveriesTotal = new Counter({
  name: 'ayphr_email_deliveries_total',
  help: 'Outbound email deliveries by result.',
  labelNames: ['result'],
  registers: [registry],
});

export const emailDeliveryDuration = new Histogram({
  name: 'ayphr_email_delivery_duration_seconds',
  help: 'Outbound email send duration in seconds.',
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Devices, Queries, Exports, Logs, Policies & Integrations
// ---------------------------------------------------------------------------

export const deviceQueriesTotal = new Counter({
  name: 'ayphr_device_queries_total',
  help: 'Device TQL query executions by result.',
  labelNames: ['result'],
  registers: [registry],
});

export const deviceQueryDuration = new Histogram({
  name: 'ayphr_device_query_duration_seconds',
  help: 'Device TQL query execution duration in seconds.',
  buckets: LLM_DURATION_BUCKETS,
  registers: [registry],
});

export const deviceQueryQueueDepth = new Gauge({
  name: 'ayphr_device_query_queue_depth',
  help: 'Current number of queued or active device queries.',
  labelNames: ['state'],
  registers: [registry],
});

export const queryAuthorRequestsTotal = new Counter({
  name: 'ayphr_query_author_requests_total',
  help: 'AI TQL Query Author requests by result and boost status.',
  labelNames: ['result', 'boosted'],
  registers: [registry],
});

export const queryAuthorDuration = new Histogram({
  name: 'ayphr_query_author_duration_seconds',
  help: 'AI TQL Query Author generation duration in seconds.',
  buckets: LLM_DURATION_BUCKETS,
  registers: [registry],
});

export const deviceExportsTotal = new Counter({
  name: 'ayphr_device_exports_total',
  help: 'Device telemetry exports by format and result.',
  labelNames: ['format', 'result'],
  registers: [registry],
});

export const deviceExportDuration = new Histogram({
  name: 'ayphr_device_export_duration_seconds',
  help: 'Device telemetry export duration in seconds.',
  buckets: LLM_DURATION_BUCKETS,
  registers: [registry],
});

export const deviceLogsTotal = new Counter({
  name: 'ayphr_device_logs_total',
  help: 'Device log events by operation (ingested, queried, pruned).',
  labelNames: ['operation'],
  registers: [registry],
});

export const deviceRetentionRunsTotal = new Counter({
  name: 'ayphr_device_retention_runs_total',
  help: 'Device retention cleanup runs by result.',
  labelNames: ['result'],
  registers: [registry],
});

export const deviceRetentionDeletedPointsTotal = new Counter({
  name: 'ayphr_device_retention_deleted_points_total',
  help: 'Total telemetry data points deleted by retention enforcement.',
  registers: [registry],
});

export const policiesEventsTotal = new Counter({
  name: 'ayphr_policies_events_total',
  help: 'Policy lifecycle and realtime broadcast events.',
  labelNames: ['event'],
  registers: [registry],
});

export const integrationsEventsTotal = new Counter({
  name: 'ayphr_integrations_events_total',
  help: 'Integration lifecycle events by event and result.',
  labelNames: ['event', 'result'],
  registers: [registry],
});

export const webhookDeliveriesTotal = new Counter({
  name: 'ayphr_webhook_deliveries_total',
  help: 'Outbound webhook deliveries by target and result.',
  labelNames: ['target', 'result'],
  registers: [registry],
});

export const webhookDeliveryDuration = new Histogram({
  name: 'ayphr_webhook_delivery_duration_seconds',
  help: 'Outbound webhook delivery duration in seconds.',
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Storage, DB, Background Tasks, WebSockets & Security
// ---------------------------------------------------------------------------

export const mongoCommandDuration = new Histogram({
  name: 'ayphr_mongo_command_duration_seconds',
  help: 'MongoDB driver command duration in seconds.',
  labelNames: ['command'],
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

export const mongoCommandErrorsTotal = new Counter({
  name: 'ayphr_mongo_command_errors_total',
  help: 'MongoDB driver command failures by command name.',
  labelNames: ['command'],
  registers: [registry],
});

export const cacheOperationDuration = new Histogram({
  name: 'ayphr_cache_operation_duration_seconds',
  help: 'Redis cache operation duration in seconds.',
  labelNames: ['cache', 'operation'],
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

export const objectStorageOperationsTotal = new Counter({
  name: 'ayphr_object_storage_operations_total',
  help: 'Object storage (GCS) operations by operation and result.',
  labelNames: ['operation', 'result'],
  registers: [registry],
});

export const objectStorageDuration = new Histogram({
  name: 'ayphr_object_storage_duration_seconds',
  help: 'Object storage (GCS) operation duration in seconds.',
  labelNames: ['operation'],
  buckets: DURATION_BUCKETS,
  registers: [registry],
});

export const backgroundTaskDuration = new Histogram({
  name: 'ayphr_background_task_duration_seconds',
  help: 'Background task execution duration in seconds.',
  labelNames: ['task', 'result'],
  buckets: LLM_DURATION_BUCKETS,
  registers: [registry],
});

export const wsConnectionsActive = new Gauge({
  name: 'ayphr_ws_connections_active',
  help: 'Currently active WebSocket connections by channel.',
  labelNames: ['channel'],
  registers: [registry],
});

export const wsConnectionsTotal = new Counter({
  name: 'ayphr_ws_connections_total',
  help: 'WebSocket connection lifecycle events by channel and event.',
  labelNames: ['channel', 'event'],
  registers: [registry],
});

export const wsMessagesTotal = new Counter({
  name: 'ayphr_ws_messages_total',
  help: 'WebSocket messages by channel, direction, and type.',
  labelNames: ['channel', 'direction', 'type'],
  registers: [registry],
});

export const passkeyEventsTotal = new Counter({
  name: 'ayphr_passkey_events_total',
  help: 'Passkey / WebAuthn events by event and result.',
  labelNames: ['event', 'result'],
  registers: [registry],
});

export const domainVerificationEventsTotal = new Counter({
  name: 'ayphr_domain_verification_events_total',
  help: 'Custom domain verification and reverification events.',
  labelNames: ['event', 'result'],
  registers: [registry],
});
