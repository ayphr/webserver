import { randomBytes } from 'node:crypto';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import {
  inspectSqlQuery,
  type AssistantToolName,
  type Team,
  type TeamMcpSettingsPayload,
  type TeamMcpSettingsUpdateRequest,
  type TeamRole,
  type User,
} from '@common';
import { CLIENT_URL } from '../../env';
import { getBearerToken, hasRoleAtLeast, hasVerifiedEmail, requireAuth } from '../auth';
import { json } from '../../lib/http';
import { createRateLimiter } from '../../lib/rateLimit';
import { getPolicyStatus } from '../../lib/policies';
import { isFeatureFlagEnabled } from '../../lib/featureFlags';
import {
  getActiveSuspensionForUserUuid,
  getDataPointStats,
  getDeviceBySerial,
  getDevicesForTeamId,
  getLocationById,
  getLocationsForTeamId,
  getMostRecentDataPoints,
  getUserFromUuid,
  toPublicDevice,
} from '../../lib/db';
import { getTeamById, getTeamByMcpUrlKey, getTeamMembers, updateTeamMcpConfig } from '../../lib/db/teams';
import {
  getActiveOAuthGrantByAccessToken,
  listActiveOAuthGrantsForTeam,
  revokeAllOAuthGrantsForTeam,
  revokeOAuthGrantById,
  toOAuthGrantSummary,
  touchOAuthGrantUsage,
  type OAuthGrantDocument,
} from '../../lib/db/oauth';
import { canManageTeamRole, getTeamMemberRole } from '../../lib/teamAccess';
import { getTeamPlanFeatures, requireMcpPlan, teamSupportsMcpServer } from '../../lib/planAccess';
import { logTeamAudit } from '../../lib/teamAuditService';
import { runWithTeamScope } from '../../lib/teamContext';
import { executeAssistantTool } from '../../lib/assistantTools';
import { executeSqlQuery } from '../../lib/sqlExecutor';
import { consumeCredits } from '../../lib/credits';
import {
  createGraphAnnotation,
  getGraphAnnotationById,
  toGraphAnnotationDto,
  updateGraphAnnotation,
} from '../../lib/db/annotations';
import { getCollection } from '../../lib/db/internal';
import { listAutomatedReports, createAutomatedReport } from '../../lib/db/reports';
import { getTeamMaxAutomatedReports } from '../../lib/planAccess';

const mcpCallLimiter = createRateLimiter(60_000, 120, 'mcp-calls');

const EXCLUDED_TOOLS = new Set<string>([
  'devices.tokens',
  'sessions.list',
  'memories.list',
  'memories.create',
  'memories.update',
  'memories.delete',
  'assistant.chats',
  'assistant.checklist.get',
  'assistant.checklist.set',
  'user.question',
]);

const WRITE_TOOLS = new Set<string>([
  'alerts.create',
  'alerts.update',
  'alerts.delete',
  'alerts.mute',
  'alerts.test',
  'notifications.read',
  'notifications.send',
  'automations.create',
  'automations.update',
  'automations.delete',
  'location.create',
  'device.rename',
]);

type VerifiedMcpContext = {
  user: User;
  team: Team;
  role: TeamRole;
  grant: OAuthGrantDocument;
  scopes: Set<string>;
  canWrite: boolean;
};

function generateUrlKey(): string {
  return randomBytes(16).toString('base64url');
}

function getMcpEndpointUrl(urlKey: string): string {
  return `${CLIENT_URL.replace(/\/+$/, '')}/mcp/${encodeURIComponent(urlKey)}`;
}

function isMemberOfTeam(user: User, teamId: string): boolean {
  return user.teamId === teamId || Boolean(user.teamIds?.includes(teamId));
}

function mcpUnauthorizedResponse(urlKey: string, error = 'unauthorized'): Response {
  const issuer = CLIENT_URL.replace(/\/+$/, '');
  return new Response(JSON.stringify({ error }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json',
      'WWW-Authenticate': `Bearer realm="ayphr-mcp", resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp/${encodeURIComponent(urlKey)}"`,
    },
  });
}

function toTextResult(data: unknown, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Re-validates grant, user health, team membership, plan tier, and live RBAC
 * on every single MCP request so role downgrades or revocations apply immediately.
 */
async function authenticateMcpRequest(
  req: Request,
  urlKey: string,
): Promise<{ ctx: VerifiedMcpContext } | { response: Response }> {
  const token = getBearerToken(req);
  if (!token) return { response: mcpUnauthorizedResponse(urlKey) };

  const grant = await getActiveOAuthGrantByAccessToken(token);
  if (!grant) return { response: mcpUnauthorizedResponse(urlKey, 'invalid_token') };

  const team = await getTeamByMcpUrlKey(urlKey);
  if (!team || team.id !== grant.teamId) {
    return { response: mcpUnauthorizedResponse(urlKey, 'invalid_resource') };
  }
  if (!team.mcp?.enabled) {
    return { response: json({ error: 'MCP server is disabled for this team' }, 403) };
  }
  if (!(await isFeatureFlagEnabled('mcp.serverEnabled', { team }))) {
    return { response: json({ error: 'MCP server is currently disabled by platform policy' }, 503) };
  }
  const planError = requireMcpPlan(team);
  if (planError) return { response: planError };

  const user = await getUserFromUuid(grant.userUuid);
  if (!user || !isMemberOfTeam(user, team.id)) {
    return { response: mcpUnauthorizedResponse(urlKey, 'access_revoked') };
  }

  if (!hasRoleAtLeast(user.role, 'staff') && await isFeatureFlagEnabled('service.suspended')) {
    return { response: json({ error: 'Service temporarily suspended' }, 503) };
  }

  const suspension = await getActiveSuspensionForUserUuid(user.uuid);
  if (suspension) {
    return { response: json({ error: 'Account suspended' }, 403) };
  }

  const policyStatus = await getPolicyStatus(user);
  if (!policyStatus || !policyStatus.upToDate) {
    return { response: json({ error: 'Policy acceptance required' }, 403) };
  }

  if (!hasVerifiedEmail(user)) {
    return { response: json({ error: 'Verified email required' }, 403) };
  }

  const limit = await mcpCallLimiter.check(`${team.id}:${grant.id}`);
  if (!limit.allowed) {
    return { response: json({ error: 'Rate limit exceeded' }, 429) };
  }

  const role = getTeamMemberRole(user, team);
  const scopes = new Set(grant.scope.split(/\s+/).filter(Boolean));
  const writeToolsFlag = await isFeatureFlagEnabled('mcp.writeToolsEnabled', { team, user });
  const canWrite = Boolean(team.mcp.allowWrites && scopes.has('mcp:write') && writeToolsFlag);

  void touchOAuthGrantUsage(grant.id).catch(() => undefined);

  return { ctx: { user, team, role, grant, scopes, canWrite } };
}

/**
 * Wraps an existing assistant tool executor with explicit team scoping,
 * write/role enforcement, and audit logging for mutations.
 */
async function runScopedAssistantTool(
  ctx: VerifiedMcpContext,
  toolName: AssistantToolName,
  input: Record<string, unknown>,
) {
  if (EXCLUDED_TOOLS.has(toolName)) {
    return toTextResult({ error: `Tool ${toolName} is not available via MCP` }, true);
  }
  if (WRITE_TOOLS.has(toolName) && !ctx.canWrite) {
    return toTextResult(
      { error: 'Write access is disabled for this MCP grant or team' },
      true,
    );
  }
  if (toolName === 'team.audit' && ctx.role !== 'manager') {
    return toTextResult({ error: 'Only team managers can read audit logs' }, true);
  }
  if (toolName === 'devices.forecast' && !getTeamPlanFeatures(ctx.team).forecasts) {
    return toTextResult({ error: 'Forecasting requires a Pro or Business plan' }, true);
  }

  // Scope async team lookups to the grant's exact teamId so switching active
  // teams on the website never leaks across team boundaries.
  const scopedResult = await runWithTeamScope(ctx.team.id, () =>
    executeAssistantTool(toolName, {
      userUuid: ctx.user.uuid,
      requestId: `mcp-${ctx.grant.id}-${Date.now()}`,
      toolId: `mcp-${toolName}`,
      input,
      askUser: async () => {
        throw new Error('Interactive questions are not supported over MCP');
      },
    }),
  );

  if (scopedResult.status === 'ok' && WRITE_TOOLS.has(toolName)) {
    await logTeamAudit({
      teamId: ctx.team.id,
      actorUuid: ctx.user.uuid,
      actorUsername: ctx.user.username,
      action: `mcp.tool.${toolName}`,
      details: { grantId: ctx.grant.id, clientName: ctx.grant.clientName },
    }).catch(() => undefined);
  }

  if (scopedResult.status === 'error') {
    return toTextResult(
      { error: scopedResult.error ?? scopedResult.summary },
      true,
    );
  }

  return toTextResult(scopedResult.data ?? { summary: scopedResult.summary });
}

function buildMcpServer(ctx: VerifiedMcpContext): McpServer {
  const server = new McpServer({
    name: 'ayphr',
    version: '1.0.0',
  });

  const registerAssistant = (
    mcpName: string,
    toolName: AssistantToolName,
    description: string,
    schema: z.ZodRawShape,
  ) => {
    server.tool(mcpName, description, schema, async (args) =>
      runScopedAssistantTool(ctx, toolName, args as Record<string, unknown>),
    );
  };

  // Devices & Telemetry
  registerAssistant('devices_list', 'devices.list', 'List devices in the team.', {
    limit: z.number().int().min(1).max(100).optional(),
  });
  registerAssistant('devices_overview', 'devices.overview', 'Overview of team devices with latest readings and online status.', {
    limit: z.number().int().min(1).max(25).optional(),
  });
  registerAssistant('devices_data', 'devices.data', 'Read recent readings for a device.', {
    deviceId: z.string().optional(),
    metric: z.enum(['temperature', 'humidity', 'airPressure', 'all']).optional(),
    hours: z.number().min(0.1).max(720).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    limit: z.number().int().min(1).max(500).optional(),
  });
  registerAssistant('devices_summary', 'devices.summary', 'Exact min/max/avg summary for one device.', {
    deviceId: z.string().optional(),
    hours: z.number().min(0.1).max(720).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  });
  registerAssistant('devices_range', 'devices.range', 'Reading counts across devices for a time window.', {
    hours: z.number().min(0.1).max(720).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    limit: z.number().int().min(1).max(25).optional(),
  });
  registerAssistant('devices_compare', 'devices.compare', 'Compare two devices across a shared time window.', {
    deviceId: z.string(),
    compareDeviceId: z.string(),
    hours: z.number().min(0.1).max(720).optional(),
  });
  registerAssistant('devices_anomalies', 'devices.anomalies', 'Detect anomalous readings on a device.', {
    deviceId: z.string().optional(),
    hours: z.number().min(0.1).max(720).optional(),
  });
  registerAssistant('devices_gaps', 'devices.gaps', 'Find reporting gaps for a device.', {
    deviceId: z.string().optional(),
    hours: z.number().min(0.1).max(720).optional(),
    gapMinutes: z.number().min(1).max(1440).optional(),
  });
  registerAssistant('devices_uptime', 'devices.uptime', 'Check uptime status of a device.', {
    deviceId: z.string().optional(),
  });
  registerAssistant('devices_logs', 'devices.logs', 'List recent activity logs for a device.', {
    deviceId: z.string().optional(),
    level: z.enum(['all', 'info', 'warning', 'error']).optional(),
    query: z.string().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  });
  registerAssistant('devices_forecast', 'devices.forecast', 'Forecast future sensor readings (Pro/Business).', {
    deviceId: z.string().optional(),
    hours: z.number().int().min(1).max(168).optional(),
  });
  registerAssistant('device_rename', 'device.rename', 'Rename a device in the team.', {
    deviceId: z.string(),
    displayName: z.string().min(1).max(100),
  });

  // Locations
  registerAssistant('locations_list', 'locations.list', 'List team locations.', {
    limit: z.number().int().min(1).max(100).optional(),
  });
  registerAssistant('locations_detail', 'locations.detail', 'Get details for a location and its devices.', {
    locationId: z.string().optional(),
  });
  registerAssistant('location_create', 'location.create', 'Create a new location (manager/helper).', {
    displayName: z.string().min(1).max(80),
  });

  // Alerts
  registerAssistant('alerts_list', 'alerts.list', 'List alert rules.', {
    deviceId: z.string().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  });
  registerAssistant('alerts_create', 'alerts.create', 'Create a new alert rule.', {
    deviceId: z.string(),
    displayName: z.string().min(1).max(100),
    logic: z.enum(['and', 'or']).optional(),
    conditions: z.array(z.record(z.string(), z.unknown())).min(1),
    integrationIds: z.array(z.string()).optional(),
    repeatIntervalMinutes: z.number().int().min(1).max(10080).optional(),
    enabled: z.boolean().optional(),
  });
  registerAssistant('alerts_update', 'alerts.update', 'Update an existing alert rule.', {
    id: z.string(),
    displayName: z.string().optional(),
    enabled: z.boolean().optional(),
    logic: z.enum(['and', 'or']).optional(),
    conditions: z.array(z.record(z.string(), z.unknown())).optional(),
    integrationIds: z.array(z.string()).optional(),
    repeatIntervalMinutes: z.number().int().min(1).max(10080).optional(),
  });
  registerAssistant('alerts_delete', 'alerts.delete', 'Delete an alert rule.', {
    id: z.string(),
  });
  registerAssistant('alerts_mute', 'alerts.mute', 'Mute or unmute an alert rule.', {
    id: z.string(),
    minutes: z.number().int().min(0).max(10080),
  });
  registerAssistant('alerts_test', 'alerts.test', 'Send a test notification for an alert.', {
    id: z.string(),
  });

  // Team & Workspace (team.audit included per config; staff/tokens/sessions/memories/chats excluded)
  registerAssistant('team_settings', 'team.settings', 'Get current team settings and plan tier.', {});
  registerAssistant('team_members', 'team.members', 'List members in the team.', {
    limit: z.number().int().min(1).max(100).optional(),
  });
  registerAssistant('team_invites', 'team.invites', 'List pending team invites (without tokens).', {
    limit: z.number().int().min(1).max(100).optional(),
  });
  registerAssistant('team_audit', 'team.audit', 'List recent team audit logs (manager only).', {
    limit: z.number().int().min(1).max(100).optional(),
  });
  registerAssistant('integrations_list', 'integrations.list', 'List team notification integrations (without webhook secrets).', {});
  registerAssistant('credits_balance', 'credits.balance', 'Get current team credit balance.', {});
  registerAssistant('user_profile', 'user.profile', 'Get the authorized user profile.', {});
  registerAssistant('help_search', 'help.search', 'Search Ayphr help documentation.', {
    query: z.string().min(1),
    limit: z.number().int().min(1).max(10).optional(),
  });

  // Notifications & Automations
  registerAssistant('notifications_list', 'notifications.list', 'List recent notifications.', {
    filter: z.enum(['all', 'unread']).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  });
  registerAssistant('notifications_read', 'notifications.read', 'Mark notifications as read.', {
    id: z.string().optional(),
    all: z.boolean().optional(),
  });
  registerAssistant('notifications_send', 'notifications.send', 'Send a notification to the authorized user.', {
    channel: z.enum(['push', 'email', 'both']),
    notificationTitle: z.string().min(1).max(120),
    body: z.string().min(1).max(1000),
  });
  registerAssistant('automations_list', 'automations.list', 'List Iris automations.', {});
  registerAssistant('automations_create', 'automations.create', 'Create an Iris automation.', {
    automationTitle: z.string().optional(),
    automationPrompt: z.string().min(1),
    intervalMinutes: z.number().int().min(15),
    delivery: z.enum(['push', 'email', 'both']),
  });
  registerAssistant('automations_update', 'automations.update', 'Update an Iris automation.', {
    id: z.string(),
    automationTitle: z.string().optional(),
    automationPrompt: z.string().optional(),
    intervalMinutes: z.number().int().min(15).optional(),
    delivery: z.enum(['push', 'email', 'both']).optional(),
    enabled: z.boolean().optional(),
  });
  registerAssistant('automations_delete', 'automations.delete', 'Delete an Iris automation.', {
    id: z.string(),
  });

  // SQL Query tool (read-only SQLite over team readings; deducts credits when boosted)
  server.tool(
    'queries_run',
    'Run a read-only SQL query against the team readings table. Set boost=true to scan more points (consumes team credits).',
    {
      query: z.string().min(1).max(4000),
      serial: z.number().int().optional(),
      hours: z.number().min(1).max(720).optional(),
      boost: z.boolean().optional(),
    },
    async ({ query, serial, hours = 24, boost = false }) => {
      try {
        return await runWithTeamScope(ctx.team.id, async () => {
          // Validate query syntax and device ownership before charging credits.
          inspectSqlQuery(query);

          const devices = await getDevicesForTeamId(ctx.team.id);
          const targets = serial !== undefined
            ? devices.filter((d) => d.serial === serial)
            : devices.slice(0, 10);
          if (serial !== undefined && targets.length === 0) {
            return toTextResult({ error: `Device ${serial} was not found in this team` }, true);
          }

          const features = getTeamPlanFeatures(ctx.team);
          const cost = boost ? features.boostedQueryCostCredits : features.queryCostCredits;
          if (cost > 0) {
            const charged = await consumeCredits(ctx.user.uuid, cost, new Date(), {
              reason: boost ? 'mcp_boosted_query' : 'mcp_query',
              referenceId: ctx.grant.id,
            });
            if (!charged?.changed) {
              return toTextResult({ error: `Insufficient credits (${cost} required)` }, true);
            }
          }

          const since = new Date(Date.now() - hours * 3600_000);
          const perDeviceLimit = boost ? 20_000 : 2_000;
          const rows = [];
          for (const device of targets) {
            const { points } = await getMostRecentDataPoints(device.serial, { since }, perDeviceLimit);
            for (const point of points) {
              rows.push({
                timestamp: point.timestamp,
                temperature: point.temperature ?? null,
                humidity: point.humidity ?? null,
                airPressure: point.airPressure ?? null,
                serial: device.serial,
                device: device.name ?? String(device.serial),
              });
            }
          }

          const result = executeSqlQuery(query, rows, { maxRows: boost ? 10_000 : 1_000 });
          return toTextResult({ rowCount: result.length, scannedRows: rows.length, rows: result });
        });
      } catch (error) {
        return toTextResult({ error: error instanceof Error ? error.message : 'Query failed' }, true);
      }
    },
  );

  // Annotations & Reports
  server.tool(
    'annotations_list',
    'List graph annotations for the team.',
    {
      scopeType: z.enum(['device', 'location']).optional(),
      scopeId: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    async ({ scopeType, scopeId, limit = 100 }) => {
      try {
        const col = await getCollection('graphAnnotations');
        const filter: Record<string, unknown> = { teamId: ctx.team.id };
        if (scopeType) filter.scopeType = scopeType;
        if (scopeId) filter.scopeId = scopeId;
        const docs = await col.find(filter).sort({ startAt: -1 }).limit(limit).toArray();
        return toTextResult({ annotations: docs.map((d) => toGraphAnnotationDto(d)) });
      } catch (error) {
        return toTextResult({ error: error instanceof Error ? error.message : 'Failed to list annotations' }, true);
      }
    },
  );

  server.tool(
    'annotations_create',
    'Create a graph annotation in the team.',
    {
      scopeType: z.enum(['device', 'location']),
      scopeId: z.string().min(1),
      body: z.string().min(1).max(1000),
      kind: z.enum(['comment', 'event']).default('comment'),
      label: z.enum(['maintenance', 'anomaly', 'note', 'calibration', 'other']).optional(),
      metricKey: z.string().optional(),
      startAt: z.string(),
      endAt: z.string().optional(),
    },
    async ({ scopeType, scopeId, body, kind, label, metricKey, startAt, endAt }) => {
      if (!ctx.canWrite) return toTextResult({ error: 'Write access is disabled' }, true);
      try {
        const parsedStart = new Date(startAt);
        if (Number.isNaN(parsedStart.getTime())) {
          return toTextResult({ error: 'Invalid startAt timestamp' }, true);
        }
        const parsedEnd = endAt ? new Date(endAt) : null;
        if (parsedEnd && Number.isNaN(parsedEnd.getTime())) {
          return toTextResult({ error: 'Invalid endAt timestamp' }, true);
        }
        if (parsedEnd && parsedEnd < parsedStart) {
          return toTextResult({ error: 'endAt must be after startAt' }, true);
        }

        if (scopeType === 'device') {
          const serial = Number(scopeId);
          if (!Number.isInteger(serial) || serial < 0) {
            return toTextResult({ error: 'Invalid device serial' }, true);
          }
          const device = await getDeviceBySerial(serial);
          if (!device || device.teamId !== ctx.team.id) {
            return toTextResult({ error: 'Device not found in this team' }, true);
          }
        } else {
          const location = await getLocationById(scopeId);
          if (!location || location.teamId !== ctx.team.id) {
            return toTextResult({ error: 'Location not found in this team' }, true);
          }
        }

        const now = new Date();
        const created = await createGraphAnnotation({
          id: randomBytes(12).toString('hex'),
          teamId: ctx.team.id,
          scopeType,
          scopeId,
          metricKey: metricKey ?? null,
          startAt: parsedStart,
          endAt: parsedEnd,
          body,
          kind,
          label: label ?? null,
          authorUuid: ctx.user.uuid,
          authorUsername: ctx.user.username,
          parentAnnotationId: null,
          createdAt: now,
          updatedAt: now,
        });
        await logTeamAudit({
          teamId: ctx.team.id,
          actorUuid: ctx.user.uuid,
          actorUsername: ctx.user.username,
          action: 'mcp.tool.annotations_create',
          details: { annotationId: created.id, grantId: ctx.grant.id },
        }).catch(() => undefined);
        return toTextResult({ annotation: created });
      } catch (error) {
        return toTextResult({ error: error instanceof Error ? error.message : 'Failed to create annotation' }, true);
      }
    },
  );

  server.tool(
    'annotations_update',
    'Update an existing graph annotation in the team.',
    {
      id: z.string().min(1),
      body: z.string().min(1).max(1000).optional(),
      label: z.enum(['maintenance', 'anomaly', 'note', 'calibration', 'other']).nullable().optional(),
    },
    async ({ id, body, label }) => {
      if (!ctx.canWrite) return toTextResult({ error: 'Write access is disabled' }, true);
      try {
        const existing = await getGraphAnnotationById(id);
        if (!existing || existing.teamId !== ctx.team.id) {
          return toTextResult({ error: 'Annotation not found' }, true);
        }
        const updated = await updateGraphAnnotation(id, {
          ...(body !== undefined ? { body } : {}),
          ...(label !== undefined ? { label } : {}),
        });
        if (!updated) return toTextResult({ error: 'Annotation not found' }, true);
        await logTeamAudit({
          teamId: ctx.team.id,
          actorUuid: ctx.user.uuid,
          actorUsername: ctx.user.username,
          action: 'mcp.tool.annotations_update',
          details: { annotationId: updated.id, grantId: ctx.grant.id },
        }).catch(() => undefined);
        return toTextResult({ annotation: updated });
      } catch (error) {
        return toTextResult({ error: error instanceof Error ? error.message : 'Failed to update annotation' }, true);
      }
    },
  );

  server.tool('reports_list', 'List automated reports for the team.', {}, async () => {
    if (!getTeamPlanFeatures(ctx.team).automatedReports) {
      return toTextResult({ error: 'Automated reports require a Pro or Business plan' }, true);
    }
    try {
      const reports = await listAutomatedReports(ctx.team.id);
      return toTextResult({ reports });
    } catch (error) {
      return toTextResult({ error: error instanceof Error ? error.message : 'Failed to list reports' }, true);
    }
  });

  server.tool(
    'reports_create',
    'Create an automated report schedule (Pro/Business, manager only).',
    {
      name: z.string().min(1).max(100),
      frequency: z.enum(['daily', 'weekly', 'monthly']),
      hour: z.number().int().min(0).max(23),
      minute: z.number().int().min(0).max(59).optional(),
      timezone: z.string().default('UTC'),
      deviceSerials: z.array(z.number().int()),
      recipientMemberUuids: z.array(z.string()).min(1),
      sections: z.array(z.enum(['summary', 'uptime', 'alerts', 'metrics'])).min(1),
    },
    async (args) => {
      if (!ctx.canWrite) return toTextResult({ error: 'Write access is disabled' }, true);
      if (ctx.role !== 'manager') return toTextResult({ error: 'Only team managers can create reports' }, true);
      if (!getTeamPlanFeatures(ctx.team).automatedReports) {
        return toTextResult({ error: 'Automated reports require a Pro or Business plan' }, true);
      }
      try {
        const [members, devices] = await Promise.all([
          getTeamMembers(ctx.team.id),
          getDevicesForTeamId(ctx.team.id),
        ]);
        const validMembers = new Set(members.map((m) => m.uuid));
        if (args.recipientMemberUuids.some((uuid) => !validMembers.has(uuid))) {
          return toTextResult({ error: 'All recipients must be members of this team' }, true);
        }
        const validSerials = new Set(devices.map((d) => d.serial));
        if (args.deviceSerials.some((serial) => !validSerials.has(serial))) {
          return toTextResult({ error: 'All selected devices must belong to this team' }, true);
        }
        const created = await createAutomatedReport(
          ctx.team.id,
          ctx.user.uuid,
          {
            name: args.name,
            enabled: true,
            schedule: {
              frequency: args.frequency,
              hour: args.hour,
              minute: args.minute ?? 0,
              timezone: args.timezone,
            },
            deviceSerials: args.deviceSerials,
            recipientMemberUuids: args.recipientMemberUuids,
            sections: args.sections,
          },
          getTeamMaxAutomatedReports(ctx.team),
        );
        await logTeamAudit({
          teamId: ctx.team.id,
          actorUuid: ctx.user.uuid,
          actorUsername: ctx.user.username,
          action: 'mcp.tool.reports_create',
          details: { reportId: created.id, grantId: ctx.grant.id },
        }).catch(() => undefined);
        return toTextResult({ report: created });
      } catch (error) {
        return toTextResult({ error: error instanceof Error ? error.message : 'Failed to create report' }, true);
      }
    },
  );

  // MCP Resources
  server.resource('team-overview', 'ayphr://team/overview', async (uri) => {
    const devices = await getDevicesForTeamId(ctx.team.id);
    const locations = await getLocationsForTeamId(ctx.team.id);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({
            teamId: ctx.team.id,
            name: ctx.team.name,
            tier: ctx.team.tier,
            role: ctx.role,
            deviceCount: devices.length,
            locationCount: locations.length,
          }),
        },
      ],
    };
  });

  server.resource('locations', 'ayphr://locations', async (uri) => {
    const locations = await getLocationsForTeamId(ctx.team.id);
    return {
      contents: [
        { uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ locations }) },
      ],
    };
  });

  server.resource(
    'device-detail',
    new ResourceTemplate('ayphr://devices/{serial}', { list: undefined }),
    async (uri, { serial }) => {
      const numeric = Number(Array.isArray(serial) ? serial[0] : serial);
      const devices = await getDevicesForTeamId(ctx.team.id);
      const device = devices.find((d) => d.serial === numeric);
      if (!device) {
        return {
          contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ error: 'Device not found' }) }],
        };
      }
      const stats = await getDataPointStats([device.serial]);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify({
              ...toPublicDevice(device),
              dataPointCount: stats.get(device.serial)?.count ?? 0,
              latestDataPoint: stats.get(device.serial)?.latest ?? null,
            }),
          },
        ],
      };
    },
  );

  return server;
}

async function mapGrantsWithUsernames(grants: OAuthGrantDocument[]) {
  const uniqueUserIds = [...new Set(grants.map((g) => g.userUuid))];
  const users = await Promise.all(uniqueUserIds.map((uuid) => getUserFromUuid(uuid)));
  const usernameMap = new Map(
    users.filter((u): u is User => Boolean(u)).map((u) => [u.uuid, u.username]),
  );
  return grants.map((g) => toOAuthGrantSummary(g, usernameMap.get(g.userUuid) ?? 'Unknown'));
}

/** Main Streamable HTTP handler for POST/GET/DELETE /mcp/:urlKey */
export async function handleMcpRequest(req: Request, params: Record<string, string>): Promise<Response> {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed on stateless MCP endpoint' }), {
      status: 405,
      headers: {
        'Content-Type': 'application/json',
        Allow: 'POST',
      },
    });
  }

  const urlKey = decodeURIComponent(params.urlKey || '');
  if (!urlKey) return json({ error: 'Missing MCP key' }, 400);

  const auth = await authenticateMcpRequest(req, urlKey);
  if ('response' in auth) return auth.response;

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless per-request
    enableJsonResponse: true,
  });
  const server = buildMcpServer(auth.ctx);

  try {
    await server.connect(transport);
    return await transport.handleRequest(req);
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

/** Team Panel GET /api/v1/team/mcp — returns MCP config + visible grants. */
export const handleTeamMcpGet = requireAuth(async (_req, user) => {
  const team = user.teamId ? await getTeamById(user.teamId) : null;
  if (!team) return json({ error: 'Team not found' }, 404);

  const canManage = canManageTeamRole(user, team);
  const supported = teamSupportsMcpServer(team);
  const mcp = team.mcp;
  const rawGrants = await listActiveOAuthGrantsForTeam(
    team.id,
    canManage ? undefined : user.uuid,
  );

  const payload: TeamMcpSettingsPayload = {
    supported,
    enabled: Boolean(supported && mcp?.enabled),
    urlKey: supported && mcp?.enabled ? (mcp.urlKey ?? null) : null,
    url: supported && mcp?.enabled && mcp?.urlKey ? getMcpEndpointUrl(mcp.urlKey) : null,
    allowWrites: Boolean(mcp?.allowWrites ?? true),
    canManage,
    grants: await mapGrantsWithUsernames(rawGrants),
  };
  return json(payload);
});

/** Team Panel PATCH /api/v1/team/mcp — manager-only enable/write-toggle/rotate. */
export const handleTeamMcpUpdate = requireAuth(async (req, user) => {
  const team = user.teamId ? await getTeamById(user.teamId) : null;
  if (!team) return json({ error: 'Team not found' }, 404);
  if (!canManageTeamRole(user, team)) return json({ error: 'Only team managers can update MCP settings' }, 403);
  const planErr = requireMcpPlan(team);
  if (planErr) return planErr;

  let body: TeamMcpSettingsUpdateRequest;
  try {
    body = (await req.json()) as TeamMcpSettingsUpdateRequest;
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const current = team.mcp ?? {
    enabled: false,
    urlKey: generateUrlKey(),
    allowWrites: true,
  };

  const nextUrlKey = body.rotateUrl ? generateUrlKey() : (current.urlKey || generateUrlKey());
  const nextEnabled = body.enabled ?? current.enabled;
  const nextAllowWrites = body.allowWrites ?? current.allowWrites;

  const updated = await updateTeamMcpConfig(team.id, {
    enabled: nextEnabled,
    urlKey: nextUrlKey,
    allowWrites: nextAllowWrites,
    enabledAt: nextEnabled ? (current.enabledAt ?? new Date()) : current.enabledAt,
    enabledByUuid: nextEnabled ? (current.enabledByUuid ?? user.uuid) : current.enabledByUuid,
  });

  if (body.enabled !== undefined && body.enabled !== current.enabled) {
    await logTeamAudit({
      teamId: team.id,
      actorUuid: user.uuid,
      actorUsername: user.username,
      action: body.enabled ? 'mcp.enabled' : 'mcp.disabled',
    }).catch(() => undefined);
    if (!body.enabled) await revokeAllOAuthGrantsForTeam(team.id);
  }

  if (body.allowWrites !== undefined && body.allowWrites !== current.allowWrites) {
    await logTeamAudit({
      teamId: team.id,
      actorUuid: user.uuid,
      actorUsername: user.username,
      action: 'mcp.allow_writes_changed',
      details: { allowWrites: body.allowWrites },
    }).catch(() => undefined);
  }

  if (body.rotateUrl) {
    await revokeAllOAuthGrantsForTeam(team.id);
    await logTeamAudit({
      teamId: team.id,
      actorUuid: user.uuid,
      actorUsername: user.username,
      action: 'mcp.url_rotated',
    }).catch(() => undefined);
  }

  const grants = await listActiveOAuthGrantsForTeam(team.id);
  const payload: TeamMcpSettingsPayload = {
    supported: true,
    enabled: Boolean(updated?.mcp?.enabled),
    urlKey: updated?.mcp?.enabled ? (updated.mcp.urlKey ?? null) : null,
    url: updated?.mcp?.enabled && updated.mcp.urlKey ? getMcpEndpointUrl(updated.mcp.urlKey) : null,
    allowWrites: Boolean(updated?.mcp?.allowWrites ?? true),
    canManage: true,
    grants: await mapGrantsWithUsernames(grants),
  };
  return json(payload);
});

/** Team Panel DELETE /api/v1/team/mcp/grants/:id */
export const handleTeamMcpGrantRevoke = requireAuth(async (_req, user, params) => {
  const team = user.teamId ? await getTeamById(user.teamId) : null;
  if (!team) return json({ error: 'Team not found' }, 404);
  const grantId = params.id || '';
  if (!grantId) return json({ error: 'Missing grant id' }, 400);

  const canManage = canManageTeamRole(user, team);
  const grants = await listActiveOAuthGrantsForTeam(team.id, canManage ? undefined : user.uuid);
  const target = grants.find((g) => g.id === grantId);
  if (!target) return json({ error: 'Grant not found' }, 404);

  await revokeOAuthGrantById(target.id);
  await logTeamAudit({
    teamId: team.id,
    actorUuid: user.uuid,
    actorUsername: user.username,
    action: 'mcp.grant_revoked',
    details: { grantId: target.id, clientName: target.clientName },
  }).catch(() => undefined);

  return json({ revoked: true });
});

/** Team Panel DELETE /api/v1/team/mcp/grants */
export const handleTeamMcpGrantsRevokeAll = requireAuth(async (_req, user) => {
  const team = user.teamId ? await getTeamById(user.teamId) : null;
  if (!team) return json({ error: 'Team not found' }, 404);
  if (!canManageTeamRole(user, team)) return json({ error: 'Only team managers can revoke all grants' }, 403);

  const count = await revokeAllOAuthGrantsForTeam(team.id);
  await logTeamAudit({
    teamId: team.id,
    actorUuid: user.uuid,
    actorUsername: user.username,
    action: 'mcp.grants_revoked_all',
    details: { count },
  }).catch(() => undefined);

  return json({ revokedCount: count });
});
