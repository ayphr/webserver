import {
  SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES,
  SUPPORT_ATTACHMENT_MAX_FILES_PER_MESSAGE,
  SUPPORT_ATTACHMENT_MAX_FILE_BYTES,
  SUPPORT_ATTACHMENT_MAX_TICKET_BYTES,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_SUBJECT_MAX_LENGTH,
  SUPPORT_SUBJECT_MIN_LENGTH,
  SUPPORT_SUSPENDED_MAX_OPEN_TICKETS,
  SUPPORT_TICKET_LABEL_NAMES,
  SUPPORT_TICKET_PRIORITY_NAMES,
  SUPPORT_TICKET_PRIORITY_RANK,
  SUPPORT_TICKET_STATUS_NAMES,
  isSupportTicketLabel,
  isSupportTicketPriority,
  isSupportTicketStatus,
  type StaffTicketView,
  type SupportTicket,
  type SupportTicketLabel,
  type SupportTicketMessage,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from '@common';
import { requireAuth, requireRole } from '../auth';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';
import { getActiveSuspensionForUserUuid, getUserFromUuid } from '../../lib/db';
import {
  bindSupportAttachmentsToMessage,
  countOpenSupportTicketsForUser,
  createSupportTicket,
  createSupportTicketAttachment,
  createSupportTicketMessage,
  deleteSupportTicketById,
  deleteSupportTicketMessageById,
  listTrailingSupportTicketEvents,
  updateSupportTicketMessage,
  getNextSupportTicketNumber,
  getStaffTicketsSummary,
  getSupportTicketAttachmentById,
  getSupportTicketAttachmentBytesUsed,
  getSupportTicketAttachmentsByIds,
  getSupportTicketById,
  getSupportTicketMessageById,
  isAttachmentOnInternalNote,
  listSupportTicketMessages,
  listSupportTicketsForStaff,
  listSupportTicketsForUser,
  updateSupportTicketById,
} from '../../lib/db/support';
import { json, parsePositiveInt, readJsonBody } from '../../lib/http';
import { buildAvatarUrl, detectAvatarContentType } from '../../lib/avatars';
import { createLogger } from '../../lib/logger';
import { staffActionsTotal } from '../../lib/metrics';
import {
  deleteObjectsByPrefix,
  getObject,
  objectStorageConfigured,
  putObject,
} from '../../lib/objectStorage';
import {
  buildSupportAttachmentObjectName,
  buildSupportAttachmentPrefix,
  isAllowedSupportAttachmentMimeType,
  newSupportId,
  notifyAssigneeOfInternalNote,
  notifyStaffOfAssignment,
  notifyStaffOfNewTicket,
  notifyStaffOfUserReply,
  notifyUserOfStaffReply,
  notifyUserOfTicketClosed,
  resolveUserSupportPlan,
} from '../../lib/support';

const log = createLogger('support-routes');

const EXTENSION_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
};

const SUPPORT_TEAM_DISPLAY_NAME = 'Support Team';

function sanitizeTicketForUser(ticket: SupportTicket): SupportTicket {
  if (!ticket.assigneeUuid && !ticket.assigneeUsername) return ticket;
  return {
    ...ticket,
    assigneeUuid: null,
    assigneeUsername: SUPPORT_TEAM_DISPLAY_NAME,
    assigneeAvatarUrl: null,
  };
}

function sanitizeMessagesForUser(messages: SupportTicketMessage[]): SupportTicketMessage[] {
  return messages.map((msg) => {
    if (msg.authorRole !== 'staff') return msg;
    return {
      ...msg,
      authorUuid: '',
      authorUsername: SUPPORT_TEAM_DISPLAY_NAME,
      authorAvatarUrl: undefined,
    };
  });
}

async function resolveParentMessageId(
  ticketId: string,
  rawParentId: unknown,
  allowInternal: boolean,
): Promise<{ ok: true; parentMessageId: string | null } | { ok: false; error: string }> {
  if (rawParentId === undefined || rawParentId === null || rawParentId === '') {
    return { ok: true, parentMessageId: null };
  }
  if (typeof rawParentId !== 'string') {
    return { ok: false, error: 'invalid parentMessageId' };
  }
  const parent = await getSupportTicketMessageById(rawParentId.trim());
  if (!parent || parent.ticketId !== ticketId || parent.kind === 'event') {
    return { ok: false, error: 'parent message not found' };
  }
  if (!allowInternal && parent.isInternalNote) {
    return { ok: false, error: 'parent message not found' };
  }
  return { ok: true, parentMessageId: parent.parentMessageId ?? parent.id };
}

const MAX_FILE_MB = Math.round(SUPPORT_ATTACHMENT_MAX_FILE_BYTES / (1024 * 1024));
const MAX_TICKET_MB = Math.round(SUPPORT_ATTACHMENT_MAX_TICKET_BYTES / (1024 * 1024));

function resolveMimeType(file: Blob): string {
  const raw = file.type?.trim().toLowerCase();
  if (raw && raw !== 'application/octet-stream') return raw;
  const name = file instanceof File ? file.name : '';
  const ext = name.includes('.') ? name.split('.').pop()?.toLowerCase() ?? '' : '';
  return EXTENSION_MIME_TYPES[ext] ?? raw ?? 'application/octet-stream';
}

function sanitizeFilename(name: string): string {
  return name.trim().replace(/[\r\n"]/g, '').replace(/\s+/g, ' ').slice(0, 255) || 'attachment';
}

function parseAttachmentIds(raw: unknown): { ok: true; ids: string[] } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, ids: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'attachmentIds must be an array' };
  const ids = [...new Set(raw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0))];
  if (ids.length > SUPPORT_ATTACHMENT_MAX_FILES_PER_MESSAGE) {
    return { ok: false, error: `up to ${SUPPORT_ATTACHMENT_MAX_FILES_PER_MESSAGE} attachments allowed per message` };
  }
  return { ok: true, ids };
}

async function parseUploadedFiles(form: Awaited<ReturnType<Request['formData']>> | null): Promise<{
  ok: true;
  files: Array<{ name: string; mimeType: string; bytes: Uint8Array; size: number }>;
} | {
  ok: false;
  response: Response;
}> {
  const rawFiles = (form?.getAll('files') ?? []).flatMap((v) => (typeof v === 'string' ? [] : [v]));
  if (rawFiles.length === 0) {
    return { ok: false, response: json({ error: 'files are required' }, 400) };
  }
  if (rawFiles.length > SUPPORT_ATTACHMENT_MAX_FILES_PER_MESSAGE) {
    return { ok: false, response: json({ error: `up to ${SUPPORT_ATTACHMENT_MAX_FILES_PER_MESSAGE} files allowed` }, 400) };
  }

  const parsed: Array<{ name: string; mimeType: string; bytes: Uint8Array; size: number }> = [];
  for (const file of rawFiles) {
    const name = sanitizeFilename(file instanceof File ? file.name : 'attachment');
    const mimeType = resolveMimeType(file);
    if (!isAllowedSupportAttachmentMimeType(mimeType)) {
      return {
        ok: false,
        response: json({
          error: 'unsupported attachment type',
          allowedMimeTypes: SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES,
        }, 400),
      };
    }
    if (file.size <= 0) {
      return { ok: false, response: json({ error: 'attachment file is empty' }, 400) };
    }
    if (file.size > SUPPORT_ATTACHMENT_MAX_FILE_BYTES) {
      return { ok: false, response: json({ error: `each attachment must be at most ${MAX_FILE_MB} MB` }, 400) };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (mimeType.startsWith('image/')) {
      const detected = detectAvatarContentType(bytes);
      if (!detected || detected !== mimeType) {
        return {
          ok: false,
          response: json({ error: 'image attachment contents do not match its declared format' }, 400),
        };
      }
    } else if (mimeType === 'application/pdf') {
      const isPdf = bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
      if (!isPdf) {
        return {
          ok: false,
          response: json({ error: 'PDF attachment contents do not match PDF format' }, 400),
        };
      }
    }
    parsed.push({
      name,
      mimeType,
      bytes,
      size: file.size,
    });
  }

  return { ok: true, files: parsed };
}

async function storeAttachments(params: {
  ticketId: string;
  uploadedByUuid: string;
  files: Array<{ name: string; mimeType: string; bytes: Uint8Array; size: number }>;
}) {
  if (!objectStorageConfigured()) {
    return { ok: false as const, response: json({ error: 'File attachments are not configured on this server' }, 503) };
  }

  const existingBytes = await getSupportTicketAttachmentBytesUsed(params.ticketId);
  const incomingBytes = params.files.reduce((sum, f) => sum + f.size, 0);
  if (existingBytes + incomingBytes > SUPPORT_ATTACHMENT_MAX_TICKET_BYTES) {
    return {
      ok: false as const,
      response: json({ error: `ticket attachments cannot exceed ${MAX_TICKET_MB} MB total` }, 400),
    };
  }

  const created = [];
  for (const file of params.files) {
    const id = newSupportId();
    const objectName = buildSupportAttachmentObjectName(params.ticketId, id);
    await putObject(objectName, file.bytes, file.mimeType);
    created.push(await createSupportTicketAttachment({
      id,
      ticketId: params.ticketId,
      uploadedByUuid: params.uploadedByUuid,
      name: file.name,
      mimeType: file.mimeType,
      size: file.size,
      objectName,
      deletedAt: null,
      createdAt: new Date(),
    }));
  }

  return { ok: true as const, attachments: created };
}

async function validateBindableAttachments(ticketId: string, uploaderUuid: string, ids: string[]) {
  if (ids.length === 0) return { ok: true as const };
  const docs = await getSupportTicketAttachmentsByIds(ids);
  if (docs.length !== ids.length) {
    return { ok: false as const, error: 'one or more attachments were not found' };
  }
  for (const doc of docs) {
    if (doc.ticketId !== ticketId || doc.uploadedByUuid !== uploaderUuid || doc.messageId) {
      return { ok: false as const, error: 'one or more attachments are invalid or already used' };
    }
  }
  return { ok: true as const };
}

// ---------------------------------------------------------------------------
// User Support Routes (allowSuspended: true)
// ---------------------------------------------------------------------------

const handleSupportTicketsList = requireAuth(async (request, user) => {
  const params = new URL(request.url).searchParams;
  const statusParam = params.get('status') ?? 'open';
  if (statusParam !== 'open' && statusParam !== 'closed' && statusParam !== 'all' && !isSupportTicketStatus(statusParam)) {
    return json({ error: 'invalid status filter' }, 400);
  }
  const page = parsePositiveInt(params.get('page'), 1);
  const pageSize = parsePositiveInt(params.get('pageSize'), 20);
  const [result, activeSuspension, openCount] = await Promise.all([
    listSupportTicketsForUser(user.uuid, { status: statusParam, page, pageSize }),
    getActiveSuspensionForUserUuid(user.uuid),
    countOpenSupportTicketsForUser(user.uuid),
  ]);
  return json({
    ...result,
    tickets: result.tickets.map(sanitizeTicketForUser),
    openCount,
    openLimit: activeSuspension ? SUPPORT_SUSPENDED_MAX_OPEN_TICKETS : null,
  });
}, { allowSuspended: true });

const handleSupportTicketCreate = requireAuth(async (request, user) => {
  if (!(await isFeatureFlagEnabled('support.ticketsEnabled', { user }))) {
    return featureFlagDisabledResponse('support.ticketsEnabled');
  }
  const contentType = request.headers.get('content-type') ?? '';
  let subject: string;
  let body: string;
  let uploadedFiles: Array<{ name: string; mimeType: string; bytes: Uint8Array; size: number }> = [];

  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData().catch(() => null);
    subject = typeof form?.get('subject') === 'string' ? String(form.get('subject')).trim() : '';
    body = typeof form?.get('body') === 'string' ? String(form.get('body')).trim() : '';
    const rawFiles = (form?.getAll('files') ?? []).filter((v) => typeof v !== 'string');
    if (rawFiles.length > 0) {
      const parsed = await parseUploadedFiles(form);
      if (!parsed.ok) return parsed.response;
      uploadedFiles = parsed.files;
    }
  } else {
    const payload = await readJsonBody(request);
    subject = typeof payload?.subject === 'string' ? payload.subject.trim() : '';
    body = typeof payload?.body === 'string' ? payload.body.trim() : '';
  }

  if (subject.length < SUPPORT_SUBJECT_MIN_LENGTH || subject.length > SUPPORT_SUBJECT_MAX_LENGTH) {
    return json({ error: `subject must be between ${SUPPORT_SUBJECT_MIN_LENGTH} and ${SUPPORT_SUBJECT_MAX_LENGTH} characters` }, 400);
  }
  if (!body || body.length > SUPPORT_MESSAGE_MAX_LENGTH) {
    return json({ error: `message is required and must be at most ${SUPPORT_MESSAGE_MAX_LENGTH} characters` }, 400);
  }

  const activeSuspension = await getActiveSuspensionForUserUuid(user.uuid);
  if (activeSuspension) {
    const openCount = await countOpenSupportTicketsForUser(user.uuid);
    if (openCount >= SUPPORT_SUSPENDED_MAX_OPEN_TICKETS) {
      return json({
        error: `Suspended accounts can have at most ${SUPPORT_SUSPENDED_MAX_OPEN_TICKETS} open support tickets at a time.`,
      }, 429);
    }
  }

  const incomingBytes = uploadedFiles.reduce((sum, f) => sum + f.size, 0);
  if (incomingBytes > SUPPORT_ATTACHMENT_MAX_TICKET_BYTES) {
    return json({ error: `attachments must be at most ${MAX_TICKET_MB} MB total` }, 400);
  }
  if (uploadedFiles.length > 0 && !objectStorageConfigured()) {
    return json({ error: 'File attachments are not configured on this server' }, 503);
  }

  const { planTier, priority, priorityRank } = await resolveUserSupportPlan(user);
  const ticketId = newSupportId();
  const messageId = newSupportId();
  const now = new Date();
  const ticketNumber = await getNextSupportTicketNumber();

  const attachmentIds: string[] = [];
  if (uploadedFiles.length > 0) {
    const stored = await storeAttachments({
      ticketId,
      uploadedByUuid: user.uuid,
      files: uploadedFiles,
    });
    if (!stored.ok) return stored.response;
    for (const attachment of stored.attachments) {
      attachmentIds.push(attachment.id);
    }
  }

  const ticket: SupportTicket = {
    id: ticketId,
    ticketNumber,
    userUuid: user.uuid,
    userUsername: user.username,
    subject,
    status: 'open',
    priority,
    priorityRank,
    planTier,
    labels: [],
    assigneeUuid: null,
    assigneeUsername: null,
    triagedAt: null,
    triagedByUuid: null,
    lastMessageAt: now,
    lastMessageByRole: 'user',
    closedAt: null,
    closedByUuid: null,
    attachmentsPurgedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await createSupportTicket(ticket);
  await createSupportTicketMessage({
    id: messageId,
    ticketId,
    authorUuid: user.uuid,
    authorUsername: user.username,
    authorRole: 'user',
    body,
    isInternalNote: false,
    attachmentIds,
    createdAt: now,
  });
  await bindSupportAttachmentsToMessage(attachmentIds, ticketId, messageId);

  void notifyStaffOfNewTicket(ticket, body).catch((error) => {
    log.warn({ error, ticketId }, 'failed to notify staff of new support ticket');
  });

  return json({ ticket: { ...ticket, userAvatarUrl: buildAvatarUrl(user) } }, 201);
}, { allowSuspended: true });

const handleSupportTicketGet = requireAuth(async (_request, user, params) => {
  const id = params.id;
  if (!id) return json({ error: 'ticket id is required' }, 400);
  const ticket = await getSupportTicketById(id);
  if (!ticket || ticket.userUuid !== user.uuid) {
    return json({ error: 'ticket not found' }, 404);
  }
  const [messages, attachmentBytesUsed] = await Promise.all([
    listSupportTicketMessages(ticket.id, { includeInternal: false }),
    getSupportTicketAttachmentBytesUsed(ticket.id),
  ]);
  return json({
    ticket: sanitizeTicketForUser(ticket),
    messages: sanitizeMessagesForUser(messages),
    attachmentBytesUsed,
  });
}, { allowSuspended: true });

const handleSupportTicketUploadAttachments = requireAuth(async (request, user, params) => {
  if (!(await isFeatureFlagEnabled('support.attachmentsEnabled', { user }))) {
    return featureFlagDisabledResponse('support.attachmentsEnabled');
  }
  const id = params.id;
  if (!id) return json({ error: 'ticket id is required' }, 400);
  const ticket = await getSupportTicketById(id);
  if (!ticket || ticket.userUuid !== user.uuid) {
    return json({ error: 'ticket not found' }, 404);
  }
  if (ticket.status === 'closed') {
    return json({ error: 'cannot upload attachments to a closed ticket' }, 409);
  }

  const form = await request.formData().catch(() => null);
  const parsed = await parseUploadedFiles(form);
  if (!parsed.ok) return parsed.response;

  const stored = await storeAttachments({
    ticketId: ticket.id,
    uploadedByUuid: user.uuid,
    files: parsed.files,
  });
  if (!stored.ok) return stored.response;
  return json({ attachments: stored.attachments }, 201);
}, { allowSuspended: true });

const handleSupportTicketDownloadAttachment = requireAuth(async (_request, user, params) => {
  const { id: ticketId, attachmentId } = params;
  if (!ticketId || !attachmentId) return json({ error: 'ticket id and attachment id are required' }, 400);

  const ticket = await getSupportTicketById(ticketId);
  if (!ticket) return json({ error: 'ticket not found' }, 404);

  const isStaff = user.role === 'staff';
  if (!isStaff && ticket.userUuid !== user.uuid) {
    return json({ error: 'ticket not found' }, 404);
  }

  const attachment = await getSupportTicketAttachmentById(attachmentId);
  if (!attachment || attachment.ticketId !== ticket.id) {
    return json({ error: 'attachment not found' }, 404);
  }
  if (attachment.deletedAt) {
    return json({ error: 'attachment has been removed after the retention period' }, 410);
  }
  if (!isStaff && (await isAttachmentOnInternalNote(ticket.id, attachment.id))) {
    return json({ error: 'attachment not found' }, 404);
  }

  if (!objectStorageConfigured()) {
    return json({ error: 'file storage is unavailable' }, 503);
  }

  const object = await getObject(attachment.objectName);
  if (!object) {
    return json({ error: 'attachment not found' }, 404);
  }

  const safeName = sanitizeFilename(attachment.name);
  const disposition = attachment.mimeType.startsWith('image/') ? 'inline' : 'attachment';
  return new Response(Buffer.from(object.data), {
    status: 200,
    headers: {
      'content-type': attachment.mimeType || 'application/octet-stream',
      'content-disposition': `${disposition}; filename="${safeName}"`,
      'cache-control': 'private, max-age=300',
      'x-content-type-options': 'nosniff',
    },
  });
}, { allowSuspended: true });

const handleSupportTicketReply = requireAuth(async (request, user, params) => {
  const id = params.id;
  if (!id) return json({ error: 'ticket id is required' }, 400);
  const ticket = await getSupportTicketById(id);
  if (!ticket || ticket.userUuid !== user.uuid) {
    return json({ error: 'ticket not found' }, 404);
  }
  if (ticket.status === 'closed') {
    return json({ error: 'this ticket is closed and cannot be reopened' }, 409);
  }

  const payload = await readJsonBody(request);
  const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
  if (!body || body.length > SUPPORT_MESSAGE_MAX_LENGTH) {
    return json({ error: `message is required and must be at most ${SUPPORT_MESSAGE_MAX_LENGTH} characters` }, 400);
  }

  const parentResult = await resolveParentMessageId(ticket.id, payload?.parentMessageId, false);
  if (!parentResult.ok) return json({ error: parentResult.error }, 400);

  const parsedIds = parseAttachmentIds(payload?.attachmentIds);
  if (!parsedIds.ok) return json({ error: parsedIds.error }, 400);
  const validAttachments = await validateBindableAttachments(ticket.id, user.uuid, parsedIds.ids);
  if (!validAttachments.ok) return json({ error: validAttachments.error }, 400);

  const now = new Date();
  const messageId = newSupportId();
  await createSupportTicketMessage({
    id: messageId,
    ticketId: ticket.id,
    authorUuid: user.uuid,
    authorUsername: user.username,
    authorRole: 'user',
    parentMessageId: parentResult.parentMessageId,
    body,
    isInternalNote: false,
    attachmentIds: parsedIds.ids,
    createdAt: now,
  });
  await bindSupportAttachmentsToMessage(parsedIds.ids, ticket.id, messageId);

  const updated = await updateSupportTicketById(ticket.id, {
    status: 'pending_staff',
    lastMessageAt: now,
    lastMessageByRole: 'user',
  });

  if (updated) {
    void notifyStaffOfUserReply(updated, user.username, body).catch((error) => {
      log.warn({ error, ticketId: ticket.id }, 'failed to notify staff of user reply');
    });
  }

  const messages = await listSupportTicketMessages(ticket.id, { includeInternal: false });
  return json({
    ticket: sanitizeTicketForUser(updated ?? ticket),
    messages: sanitizeMessagesForUser(messages),
  }, 201);
}, { allowSuspended: true });

const handleSupportTicketClose = requireAuth(async (_request, user, params) => {
  const id = params.id;
  if (!id) return json({ error: 'ticket id is required' }, 400);
  const ticket = await getSupportTicketById(id);
  if (!ticket || ticket.userUuid !== user.uuid) {
    return json({ error: 'ticket not found' }, 404);
  }
  if (ticket.status === 'closed') {
    return json({ ticket: sanitizeTicketForUser(ticket) });
  }

  const now = new Date();
  const updated = await updateSupportTicketById(ticket.id, {
    status: 'closed',
    closedAt: now,
    closedByUuid: user.uuid,
  });
  return json({ ticket: sanitizeTicketForUser(updated ?? ticket) });
}, { allowSuspended: true });

// ---------------------------------------------------------------------------
// Staff Support Ticket Routes
// ---------------------------------------------------------------------------

const handleStaffTicketsSummary = requireRole('staff', async (_request, staffUser) => {
  const summary = await getStaffTicketsSummary(staffUser.uuid);
  return json(summary);
});

const handleStaffTicketsList = requireRole('staff', async (request, staffUser) => {
  const params = new URL(request.url).searchParams;
  const viewParam = params.get('view') ?? 'unassigned';
  if (viewParam !== 'unassigned' && viewParam !== 'mine' && viewParam !== 'all' && viewParam !== 'closed') {
    return json({ error: 'view must be unassigned, mine, all, or closed' }, 400);
  }

  const statusParam = params.get('status');
  if (statusParam && !isSupportTicketStatus(statusParam)) {
    return json({ error: 'invalid status filter' }, 400);
  }
  const labelParam = params.get('label');
  if (labelParam && !isSupportTicketLabel(labelParam)) {
    return json({ error: 'invalid label filter' }, 400);
  }
  const priorityParam = params.get('priority');
  if (priorityParam && !isSupportTicketPriority(priorityParam)) {
    return json({ error: 'invalid priority filter' }, 400);
  }

  const result = await listSupportTicketsForStaff(staffUser.uuid, {
    view: viewParam as StaffTicketView,
    status: (statusParam as SupportTicketStatus | null) ?? undefined,
    label: (labelParam as SupportTicketLabel | null) ?? undefined,
    priority: (priorityParam as SupportTicketPriority | null) ?? undefined,
    assigneeUuid: params.get('assigneeUuid')?.trim() || undefined,
    q: params.get('q')?.trim() || undefined,
    page: parsePositiveInt(params.get('page'), 1),
    pageSize: parsePositiveInt(params.get('pageSize'), 20),
  });
  return json(result);
});

const handleStaffTicketGet = requireRole('staff', async (_request, _staffUser, params) => {
  const id = params.id;
  if (!id) return json({ error: 'ticket id is required' }, 400);
  const ticket = await getSupportTicketById(id);
  if (!ticket) return json({ error: 'ticket not found' }, 404);
  const [messages, attachmentBytesUsed] = await Promise.all([
    listSupportTicketMessages(ticket.id, { includeInternal: true }),
    getSupportTicketAttachmentBytesUsed(ticket.id),
  ]);
  return json({ ticket, messages, attachmentBytesUsed });
});

const handleStaffTicketUpdate = requireRole('staff', async (request, staffUser, params) => {
  const id = params.id;
  if (!id) return json({ error: 'ticket id is required' }, 400);
  const ticket = await getSupportTicketById(id);
  if (!ticket) return json({ error: 'ticket not found' }, 404);

  const body = await readJsonBody(request);
  if (!body) return json({ error: 'invalid request body' }, 400);

  const updates: Partial<SupportTicket> = {};
  let newAssigneeUuid: string | null | undefined;
  let closingNow = false;
  let triagedNow = false;

  if (body.subject !== undefined) {
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    if (subject.length < SUPPORT_SUBJECT_MIN_LENGTH || subject.length > SUPPORT_SUBJECT_MAX_LENGTH) {
      return json({ error: `subject must be between ${SUPPORT_SUBJECT_MIN_LENGTH} and ${SUPPORT_SUBJECT_MAX_LENGTH} characters` }, 400);
    }
    updates.subject = subject;
  }

  if (body.priority !== undefined) {
    if (!isSupportTicketPriority(body.priority)) {
      return json({ error: 'invalid priority' }, 400);
    }
    updates.priority = body.priority;
    updates.priorityRank = SUPPORT_TICKET_PRIORITY_RANK[body.priority];
  }

  if (body.labels !== undefined) {
    if (!Array.isArray(body.labels)) {
      return json({ error: 'labels must be an array' }, 400);
    }
    const labels: SupportTicketLabel[] = [];
    for (const label of body.labels) {
      if (!isSupportTicketLabel(label)) {
        return json({ error: `invalid label "${String(label)}"` }, 400);
      }
      if (!labels.includes(label)) labels.push(label);
    }
    updates.labels = labels;
    if (labels.length > 0 && !ticket.triagedAt) triagedNow = true;
  }

  if (body.assigneeUuid !== undefined) {
    if (body.assigneeUuid === null || body.assigneeUuid === '') {
      updates.assigneeUuid = null;
      updates.assigneeUsername = null;
      newAssigneeUuid = null;
    } else if (typeof body.assigneeUuid === 'string') {
      const assignee = await getUserFromUuid(body.assigneeUuid);
      if (!assignee || assignee.role !== 'staff') {
        return json({ error: 'assignee must be a staff member' }, 400);
      }
      updates.assigneeUuid = assignee.uuid;
      updates.assigneeUsername = assignee.username;
      if (assignee.uuid !== ticket.assigneeUuid) newAssigneeUuid = assignee.uuid;
      if (!ticket.triagedAt) triagedNow = true;
    } else {
      return json({ error: 'invalid assigneeUuid' }, 400);
    }
  }

  if (body.status !== undefined) {
    if (!isSupportTicketStatus(body.status)) {
      return json({ error: 'invalid status' }, 400);
    }
    if (ticket.status === 'closed' && body.status !== 'closed') {
      return json({ error: 'closed tickets cannot be reopened' }, 409);
    }
    if (body.status === 'closed' && ticket.status !== 'closed') {
      const now = new Date();
      updates.status = 'closed';
      updates.closedAt = now;
      updates.closedByUuid = staffUser.uuid;
      closingNow = true;
    } else {
      updates.status = body.status;
    }
  }

  if (triagedNow) {
    updates.triagedAt = new Date();
    updates.triagedByUuid = staffUser.uuid;
  }

  const updated = await updateSupportTicketById(ticket.id, updates);
  if (!updated) return json({ error: 'ticket not found' }, 404);

  staffActionsTotal.inc({ action: closingNow ? 'ticket_close' : 'ticket_update' });

  type PendingEvent = {
    field: 'subject' | 'status' | 'priority' | 'assignee' | 'label';
    from: string;
    to: string;
    body: string;
  };

  const pendingEvents: PendingEvent[] = [];
  if (updates.subject !== undefined && updates.subject !== ticket.subject) {
    pendingEvents.push({
      field: 'subject',
      from: ticket.subject,
      to: updates.subject,
      body: `changed subject to "${updates.subject}"`,
    });
  }
  if (updates.status !== undefined && updates.status !== ticket.status) {
    pendingEvents.push({
      field: 'status',
      from: ticket.status,
      to: updates.status,
      body: `moved from ${SUPPORT_TICKET_STATUS_NAMES[ticket.status]} to ${SUPPORT_TICKET_STATUS_NAMES[updates.status]}`,
    });
  }
  if (updates.priority !== undefined && updates.priority !== ticket.priority) {
    const prevRank = SUPPORT_TICKET_PRIORITY_RANK[ticket.priority];
    const nextRank = SUPPORT_TICKET_PRIORITY_RANK[updates.priority];
    const verb = nextRank > prevRank ? 'raised' : 'lowered';
    pendingEvents.push({
      field: 'priority',
      from: ticket.priority,
      to: updates.priority,
      body: `${verb} priority from ${SUPPORT_TICKET_PRIORITY_NAMES[ticket.priority]} to ${SUPPORT_TICKET_PRIORITY_NAMES[updates.priority]}`,
    });
  }
  if (updates.assigneeUuid !== undefined && updates.assigneeUuid !== ticket.assigneeUuid) {
    const nextAssignee = updates.assigneeUuid ?? '';
    const prevAssignee = ticket.assigneeUuid ?? '';
    pendingEvents.push({
      field: 'assignee',
      from: prevAssignee,
      to: nextAssignee,
      body: updates.assigneeUsername
        ? (updates.assigneeUuid === staffUser.uuid ? 'self-assigned the ticket' : `assigned to ${updates.assigneeUsername}`)
        : 'unassigned the ticket',
    });
  }
  if (updates.labels !== undefined) {
    const prevSet = new Set(ticket.labels);
    const nextSet = new Set(updates.labels);
    for (const label of updates.labels) {
      if (!prevSet.has(label)) {
        pendingEvents.push({
          field: 'label',
          from: `removed:${label}`,
          to: `added:${label}`,
          body: `added label ${SUPPORT_TICKET_LABEL_NAMES[label]}`,
        });
      }
    }
    for (const label of ticket.labels) {
      if (!nextSet.has(label)) {
        pendingEvents.push({
          field: 'label',
          from: `added:${label}`,
          to: `removed:${label}`,
          body: `removed label ${SUPPORT_TICKET_LABEL_NAMES[label]}`,
        });
      }
    }
  }

  if (pendingEvents.length > 0) {
    const COALESCE_WINDOW_MS = 2 * 60 * 1000;
    const baseTime = Date.now();
    const trailing = await listTrailingSupportTicketEvents(
      updated.id,
      staffUser.uuid,
      new Date(baseTime - COALESCE_WINDOW_MS),
    );
    const usedIds = new Set<string>();

    const formatCoalescedBody = (event: PendingEvent, originalFrom: string): string => {
      if (event.field === 'status') {
        const fromName = SUPPORT_TICKET_STATUS_NAMES[originalFrom as SupportTicketStatus] ?? originalFrom;
        const toName = SUPPORT_TICKET_STATUS_NAMES[event.to as SupportTicketStatus] ?? event.to;
        return `moved from ${fromName} to ${toName}`;
      }
      if (event.field === 'priority') {
        const prevRank = SUPPORT_TICKET_PRIORITY_RANK[originalFrom as SupportTicketPriority] ?? 0;
        const nextRank = SUPPORT_TICKET_PRIORITY_RANK[event.to as SupportTicketPriority] ?? 0;
        const verb = nextRank > prevRank ? 'raised' : 'lowered';
        const fromName = SUPPORT_TICKET_PRIORITY_NAMES[originalFrom as SupportTicketPriority] ?? originalFrom;
        const toName = SUPPORT_TICKET_PRIORITY_NAMES[event.to as SupportTicketPriority] ?? event.to;
        return `${verb} priority from ${fromName} to ${toName}`;
      }
      return event.body;
    };

    const matchesTrailingLabel = (doc: { body: string; eventMeta?: { field: string; from: string; to: string } }, event: PendingEvent) => {
      if (doc.eventMeta?.field === 'label') {
        return doc.eventMeta.to === event.from && doc.eventMeta.from === event.to;
      }
      const oppositePrefix = event.to.startsWith('added:') ? 'removed label ' : 'added label ';
      const labelKey = event.to.slice(event.to.indexOf(':') + 1) as SupportTicketLabel;
      const labelName = SUPPORT_TICKET_LABEL_NAMES[labelKey];
      return Boolean(labelName && doc.body === `${oppositePrefix}${labelName}`);
    };

    for (let idx = 0; idx < pendingEvents.length; idx++) {
      const event = pendingEvents[idx]!;
      const eventTime = new Date(baseTime + idx);

      if (event.field === 'label') {
        const match = trailing.find((doc) => !usedIds.has(doc.id) && matchesTrailingLabel(doc, event));
        if (match) {
          usedIds.add(match.id);
          await deleteSupportTicketMessageById(match.id);
          continue;
        }
      } else {
        const match = trailing.find((doc) => !usedIds.has(doc.id) && doc.eventMeta?.field === event.field);
        if (match?.eventMeta) {
          usedIds.add(match.id);
          if (match.eventMeta.from === event.to) {
            await deleteSupportTicketMessageById(match.id);
          } else {
            await updateSupportTicketMessage(match.id, {
              body: formatCoalescedBody(event, match.eventMeta.from),
              createdAt: eventTime,
              eventMeta: { field: event.field, from: match.eventMeta.from, to: event.to },
            });
          }
          continue;
        }
      }

      await createSupportTicketMessage({
        id: newSupportId(),
        ticketId: updated.id,
        authorUuid: staffUser.uuid,
        authorUsername: staffUser.username,
        authorRole: 'staff',
        kind: 'event',
        eventMeta: { field: event.field, from: event.from, to: event.to },
        body: event.body,
        isInternalNote: true,
        attachmentIds: [],
        createdAt: eventTime,
      });
    }
  }

  if (newAssigneeUuid && newAssigneeUuid !== staffUser.uuid) {
    void notifyStaffOfAssignment(updated, newAssigneeUuid, staffUser.username).catch((error) => {
      log.warn({ error, ticketId: updated.id }, 'failed to notify staff of assignment');
    });
  }
  if (closingNow) {
    void notifyUserOfTicketClosed(updated, staffUser.username).catch((error) => {
      log.warn({ error, ticketId: updated.id }, 'failed to notify user of ticket closure');
    });
  }

  return json({ ticket: updated });
});

const handleStaffTicketUploadAttachments = requireRole('staff', async (request, staffUser, params) => {
  const id = params.id;
  if (!id) return json({ error: 'ticket id is required' }, 400);
  const ticket = await getSupportTicketById(id);
  if (!ticket) return json({ error: 'ticket not found' }, 404);

  const form = await request.formData().catch(() => null);
  const parsed = await parseUploadedFiles(form);
  if (!parsed.ok) return parsed.response;

  const stored = await storeAttachments({
    ticketId: ticket.id,
    uploadedByUuid: staffUser.uuid,
    files: parsed.files,
  });
  if (!stored.ok) return stored.response;
  return json({ attachments: stored.attachments }, 201);
});

const handleStaffTicketMessageCreate = requireRole('staff', async (request, staffUser, params) => {
  const id = params.id;
  if (!id) return json({ error: 'ticket id is required' }, 400);
  const ticket = await getSupportTicketById(id);
  if (!ticket) return json({ error: 'ticket not found' }, 404);

  const payload = await readJsonBody(request);
  const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
  const isInternalNote = payload?.isInternalNote === true;

  if (!body || body.length > SUPPORT_MESSAGE_MAX_LENGTH) {
    return json({ error: `message is required and must be at most ${SUPPORT_MESSAGE_MAX_LENGTH} characters` }, 400);
  }

  if (ticket.status === 'closed' && !isInternalNote) {
    return json({ error: 'closed tickets cannot receive public replies; use an internal note instead' }, 409);
  }

  const parentResult = await resolveParentMessageId(ticket.id, payload?.parentMessageId, true);
  if (!parentResult.ok) return json({ error: parentResult.error }, 400);

  const parsedIds = parseAttachmentIds(payload?.attachmentIds);
  if (!parsedIds.ok) return json({ error: parsedIds.error }, 400);
  const validAttachments = await validateBindableAttachments(ticket.id, staffUser.uuid, parsedIds.ids);
  if (!validAttachments.ok) return json({ error: validAttachments.error }, 400);

  const now = new Date();
  const messageId = newSupportId();
  await createSupportTicketMessage({
    id: messageId,
    ticketId: ticket.id,
    authorUuid: staffUser.uuid,
    authorUsername: staffUser.username,
    authorRole: 'staff',
    parentMessageId: parentResult.parentMessageId,
    body,
    isInternalNote,
    attachmentIds: parsedIds.ids,
    createdAt: now,
  });
  await bindSupportAttachmentsToMessage(parsedIds.ids, ticket.id, messageId);

  let updated = ticket;
  if (!isInternalNote) {
    const next = await updateSupportTicketById(ticket.id, {
      status: 'pending_user',
      lastMessageAt: now,
      lastMessageByRole: 'staff',
      ...(ticket.triagedAt ? {} : { triagedAt: now, triagedByUuid: staffUser.uuid }),
    });
    if (next) updated = next;
    staffActionsTotal.inc({ action: 'ticket_reply' });
    void notifyUserOfStaffReply(updated, staffUser.username, body).catch((error) => {
      log.warn({ error, ticketId: ticket.id }, 'failed to notify user of staff reply');
    });
  } else {
    void notifyAssigneeOfInternalNote(updated, staffUser.uuid, staffUser.username, body).catch((error) => {
      log.warn({ error, ticketId: ticket.id }, 'failed to notify assignee of internal note');
    });
  }

  const messages = await listSupportTicketMessages(ticket.id, { includeInternal: true });
  return json({ ticket: updated, messages }, 201);
});

const handleStaffTicketDelete = requireRole('staff', async (_request, _staffUser, params) => {
  const id = params.id;
  if (!id) return json({ error: 'ticket id is required' }, 400);
  const ticket = await getSupportTicketById(id);
  if (!ticket) return json({ error: 'ticket not found' }, 404);

  if (objectStorageConfigured()) {
    await deleteObjectsByPrefix(buildSupportAttachmentPrefix(ticket.id)).catch((error) => {
      log.warn({ error, ticketId: ticket.id }, 'failed to delete ticket attachments during ticket deletion');
    });
  }

  await deleteSupportTicketById(ticket.id);
  staffActionsTotal.inc({ action: 'ticket_delete' });
  return json({ deleted: true });
});

export {
  handleSupportTicketsList,
  handleSupportTicketCreate,
  handleSupportTicketGet,
  handleSupportTicketUploadAttachments,
  handleSupportTicketDownloadAttachment,
  handleSupportTicketReply,
  handleSupportTicketClose,
  handleStaffTicketsSummary,
  handleStaffTicketsList,
  handleStaffTicketGet,
  handleStaffTicketUpdate,
  handleStaffTicketUploadAttachments,
  handleStaffTicketMessageCreate,
  handleStaffTicketDelete,
};
