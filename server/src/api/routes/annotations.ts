import {
  GRAPH_ANNOTATION_BODY_MAX_LENGTH,
  GRAPH_ANNOTATION_LABELS,
  GRAPH_ANNOTATION_SCOPES,
  type GraphAnnotation,
  type GraphAnnotationLabel,
  type GraphAnnotationScopeType,
  type User,
} from '@common';
import { json, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import { getTeamContext } from '../../lib/teamContext';
import {
  createGraphAnnotation,
  deleteGraphAnnotationAndReplies,
  getCollection,
  getDeviceBySerial,
  getGraphAnnotationById,
  getLocationById,
  listGraphAnnotationsInRange,
  updateGraphAnnotation,
} from '../../lib/db';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';

function parseDateParam(raw: unknown): Date | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseLabel(raw: unknown): GraphAnnotationLabel | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw === 'string' && (GRAPH_ANNOTATION_LABELS as readonly string[]).includes(raw)) {
    return raw as GraphAnnotationLabel;
  }
  return undefined;
}

function parseMetricKey(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return undefined;
  return trimmed;
}

async function verifyScopeOwnership(
  scopeType: GraphAnnotationScopeType,
  scopeId: string,
  teamId: string,
): Promise<{ ok: true; serials: number[] } | { ok: false; status: number; error: string }> {
  if (scopeType === 'device') {
    const serial = Number(scopeId);
    if (!Number.isInteger(serial) || serial < 0) {
      return { ok: false, status: 400, error: 'invalid device serial' };
    }
    const device = await getDeviceBySerial(serial);
    if (!device) return { ok: false, status: 404, error: 'device not found' };
    if (device.teamId !== teamId) return { ok: false, status: 403, error: 'forbidden' };
    return { ok: true, serials: [serial] };
  }

  const location = await getLocationById(scopeId);
  if (!location) return { ok: false, status: 404, error: 'location not found' };
  if (location.teamId !== teamId) return { ok: false, status: 403, error: 'forbidden' };

  const devicesCol = await getCollection('devices');
  const devices = await devicesCol
    .find({ teamId, locationId: location.id }, { projection: { serial: 1 } })
    .toArray();
  return { ok: true, serials: devices.map((d) => d.serial) };
}

async function loadSystemEvents(params: {
  teamId: string;
  scopeType: GraphAnnotationScopeType;
  scopeId: string;
  serials: number[];
  from: Date;
  to: Date;
}): Promise<GraphAnnotation[]> {
  if (params.serials.length === 0) return [];

  const [alertsCol, logsCol] = await Promise.all([
    getCollection('alerts'),
    getCollection('deviceLogs'),
  ]);

  const [alerts, logs] = await Promise.all([
    alertsCol
      .find({
        teamId: params.teamId,
        serial: { $in: params.serials },
        lastTriggeredAt: { $gte: params.from, $lte: params.to },
      })
      .sort({ lastTriggeredAt: 1 })
      .limit(100)
      .toArray(),
    logsCol
      .find({
        serial: { $in: params.serials },
        level: { $in: ['warning', 'error'] },
        createdAt: { $gte: params.from, $lte: params.to },
      })
      .sort({ createdAt: 1 })
      .limit(150)
      .toArray(),
  ]);

  const items: GraphAnnotation[] = [];

  for (const alert of alerts) {
    if (!alert.lastTriggeredAt) continue;
    const at = alert.lastTriggeredAt.toISOString();
    items.push({
      id: `sys:alert:${alert.id}:${alert.lastTriggeredAt.getTime()}`,
      teamId: params.teamId,
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      metricKey: null,
      startAt: at,
      endAt: null,
      body: `**Alert triggered:** ${alert.name}`,
      kind: 'alert',
      label: 'anomaly',
      authorUuid: 'system',
      authorUsername: 'System Alert',
      authorAvatarUrl: null,
      parentAnnotationId: null,
      readOnly: true,
      source: {
        type: 'alert',
        level: 'warning',
        deviceSerial: alert.serial,
        name: alert.name,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  for (const log of logs) {
    const at = log.createdAt.toISOString();
    items.push({
      id: `sys:log:${log.id}`,
      teamId: params.teamId,
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      metricKey: null,
      startAt: at,
      endAt: null,
      body: `**${log.event.replace(/_/g, ' ')}**${log.message ? ` — ${log.message}` : ''}`,
      kind: 'event',
      label: 'note',
      authorUuid: 'system',
      authorUsername: 'System Event',
      authorAvatarUrl: null,
      parentAnnotationId: null,
      readOnly: true,
      source: {
        type: 'device_log',
        level: log.level,
        deviceSerial: log.serial,
        event: log.event,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  return items;
}

export const handleAnnotationsList = requireAuth(async (request, user: User) => {
  const url = new URL(request.url);
  const scopeType = url.searchParams.get('scopeType') as GraphAnnotationScopeType | null;
  const scopeId = url.searchParams.get('scopeId')?.trim() ?? '';
  const metricKey = url.searchParams.get('metricKey')?.trim() || null;
  const from = parseDateParam(url.searchParams.get('from'));
  const to = parseDateParam(url.searchParams.get('to'));
  const includeEvents = url.searchParams.get('includeEvents') !== 'false';

  if (!scopeType || !(GRAPH_ANNOTATION_SCOPES as readonly string[]).includes(scopeType)) {
    return json({ error: 'invalid scopeType' }, 400);
  }
  if (!scopeId) return json({ error: 'scopeId is required' }, 400);
  if (!from || !to || to < from) {
    return json({ error: 'invalid from/to range' }, 400);
  }

  const { scopeUuid } = await getTeamContext(user);
  const scopeCheck = await verifyScopeOwnership(scopeType, scopeId, scopeUuid);
  if (!scopeCheck.ok) {
    return json({ error: scopeCheck.error }, scopeCheck.status);
  }

  const userAnnotations = await listGraphAnnotationsInRange({
    teamId: scopeUuid,
    scopeType,
    scopeId,
    metricKey,
    from,
    to,
  });

  const systemItems = includeEvents
    ? await loadSystemEvents({
        teamId: scopeUuid,
        scopeType,
        scopeId,
        serials: scopeCheck.serials,
        from,
        to,
      })
    : [];

  return json({ annotations: [...userAnnotations, ...systemItems] });
});

export const handleAnnotationCreate = requireAuth(async (request, user: User) => {
  const body = await readJsonBody(request);
  const scopeType = body?.scopeType as GraphAnnotationScopeType | undefined;
  const scopeId = typeof body?.scopeId === 'string' ? body.scopeId.trim() : '';
  const text = typeof body?.body === 'string' ? body.body.trim() : '';
  const startAt = parseDateParam(body?.startAt);
  const rawEndAt = body?.endAt;
  const endAt = rawEndAt === null || rawEndAt === undefined || rawEndAt === ''
    ? null
    : parseDateParam(rawEndAt);
  const label = parseLabel(body?.label);
  if (body?.label !== undefined && body?.label !== null && body?.label !== '' && label === undefined) {
    return json({ error: 'invalid label' }, 400);
  }
  const metricKey = parseMetricKey(body?.metricKey);
  const rawParentId = typeof body?.parentAnnotationId === 'string' ? body.parentAnnotationId.trim() : '';

  if (!scopeType || !(GRAPH_ANNOTATION_SCOPES as readonly string[]).includes(scopeType)) {
    return json({ error: 'invalid scopeType' }, 400);
  }
  if (!scopeId) return json({ error: 'scopeId is required' }, 400);
  if (!text) return json({ error: 'annotation body is required' }, 400);
  if (text.length > GRAPH_ANNOTATION_BODY_MAX_LENGTH) {
    return json({ error: `annotation body must be at most ${GRAPH_ANNOTATION_BODY_MAX_LENGTH} characters` }, 400);
  }
  if (!startAt) return json({ error: 'invalid startAt timestamp' }, 400);
  if (rawEndAt !== null && rawEndAt !== undefined && rawEndAt !== '' && !endAt) {
    return json({ error: 'invalid endAt timestamp' }, 400);
  }
  if (endAt && endAt < startAt) {
    return json({ error: 'endAt must be after startAt' }, 400);
  }

  const { scopeUuid, team } = await getTeamContext(user);
  if (!(await isFeatureFlagEnabled('annotations.enabled', { team, user }))) {
    return featureFlagDisabledResponse('annotations.enabled');
  }
  const scopeCheck = await verifyScopeOwnership(scopeType, scopeId, scopeUuid);
  if (!scopeCheck.ok) {
    return json({ error: scopeCheck.error }, scopeCheck.status);
  }

  // Flatten sub-replies to the root thread annotation.
  let resolvedParentId: string | null = null;
  let effectiveStartAt = startAt;
  let effectiveEndAt = endAt;
  let effectiveMetricKey = metricKey ?? null;

  if (rawParentId) {
    const parent = await getGraphAnnotationById(rawParentId);
    if (!parent || parent.teamId !== scopeUuid) {
      return json({ error: 'parent annotation not found' }, 404);
    }
    if (parent.scopeType !== scopeType || parent.scopeId !== scopeId) {
      return json({ error: 'parent annotation belongs to a different scope' }, 400);
    }
    resolvedParentId = parent.parentAnnotationId || parent.id;
    effectiveStartAt = parent.startAt;
    effectiveEndAt = parent.endAt ?? null;
    effectiveMetricKey = parent.metricKey ?? null;
  }

  const now = new Date();
  const created = await createGraphAnnotation({
    id: crypto.randomUUID(),
    teamId: scopeUuid,
    scopeType,
    scopeId,
    metricKey: effectiveMetricKey,
    startAt: effectiveStartAt,
    endAt: effectiveEndAt,
    body: text,
    kind: 'comment',
    label: resolvedParentId ? null : (label ?? null),
    authorUuid: user.uuid,
    authorUsername: user.username,
    parentAnnotationId: resolvedParentId,
    createdAt: now,
    updatedAt: now,
  });

  return json({ annotation: created }, 201);
});

export const handleAnnotationUpdate = requireAuth(async (request, user: User, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const existing = await getGraphAnnotationById(id);
  if (!existing) return json({ error: 'not found' }, 404);

  const { scopeUuid, role, team } = await getTeamContext(user);
  if (!(await isFeatureFlagEnabled('annotations.enabled', { team, user }))) {
    return featureFlagDisabledResponse('annotations.enabled');
  }
  if (existing.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);

  const canModify =
    existing.authorUuid === user.uuid || role === 'manager' || user.role === 'staff';
  if (!canModify) {
    return json({ error: 'only the author or a team manager can edit this annotation' }, 403);
  }

  const body = await readJsonBody(request);
  const updates: {
    body?: string;
    label?: GraphAnnotationLabel | null;
    startAt?: Date;
    endAt?: Date | null;
    metricKey?: string | null;
  } = {};

  if (body?.body !== undefined) {
    const text = typeof body.body === 'string' ? body.body.trim() : '';
    if (!text) return json({ error: 'annotation body cannot be empty' }, 400);
    if (text.length > GRAPH_ANNOTATION_BODY_MAX_LENGTH) {
      return json({ error: `annotation body must be at most ${GRAPH_ANNOTATION_BODY_MAX_LENGTH} characters` }, 400);
    }
    updates.body = text;
  }

  if (existing.parentAnnotationId) {
    if (
      body?.label !== undefined
      || body?.metricKey !== undefined
      || body?.startAt !== undefined
      || body?.endAt !== undefined
    ) {
      return json({ error: 'cannot change time, metric, or label on a reply annotation' }, 400);
    }
  }

  if (body?.label !== undefined) {
    const parsed = parseLabel(body.label);
    if (parsed === undefined) return json({ error: 'invalid label' }, 400);
    updates.label = parsed;
  }

  if (body?.metricKey !== undefined) {
    const parsed = parseMetricKey(body.metricKey);
    if (parsed === undefined) return json({ error: 'invalid metricKey' }, 400);
    updates.metricKey = parsed;
  }

  if (body?.startAt !== undefined) {
    const startAt = parseDateParam(body.startAt);
    if (!startAt) return json({ error: 'invalid startAt' }, 400);
    updates.startAt = startAt;
  }

  if (body?.endAt !== undefined) {
    if (body.endAt === null || body.endAt === '') {
      updates.endAt = null;
    } else {
      const endAt = parseDateParam(body.endAt);
      if (!endAt) return json({ error: 'invalid endAt' }, 400);
      updates.endAt = endAt;
    }
  }

  const nextStart = updates.startAt ?? existing.startAt;
  const nextEnd = updates.endAt !== undefined ? updates.endAt : existing.endAt;
  if (nextEnd && nextEnd < nextStart) {
    return json({ error: 'endAt must be after startAt' }, 400);
  }

  const updated = await updateGraphAnnotation(id, updates);
  if (!updated) return json({ error: 'not found' }, 404);
  return json({ annotation: updated });
});

export const handleAnnotationDelete = requireAuth(async (_request, user: User, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const existing = await getGraphAnnotationById(id);
  if (!existing) return json({ error: 'not found' }, 404);

  const { scopeUuid, role, team } = await getTeamContext(user);
  if (!(await isFeatureFlagEnabled('annotations.enabled', { team, user }))) {
    return featureFlagDisabledResponse('annotations.enabled');
  }
  if (existing.teamId !== scopeUuid) return json({ error: 'forbidden' }, 403);

  const canModify =
    existing.authorUuid === user.uuid || role === 'manager' || user.role === 'staff';
  if (!canModify) {
    return json({ error: 'only the author or a team manager can delete this annotation' }, 403);
  }

  const deleted = await deleteGraphAnnotationAndReplies(id);
  if (!deleted) return json({ error: 'not found' }, 404);
  return json({ deleted: true });
});
