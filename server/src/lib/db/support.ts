import type { Filter } from 'mongodb';
import {
  type StaffTicketListQuery,
  type StaffTicketsSummary,
  type SupportTicket,
  type SupportTicketAttachment,
  type SupportTicketListQuery,
  type SupportTicketMessage,
} from '@common';
import {
  SUPPORT_COUNTERS_COLLECTION,
  SUPPORT_TICKETS_COLLECTION,
  SUPPORT_TICKET_ATTACHMENTS_COLLECTION,
  SUPPORT_TICKET_MESSAGES_COLLECTION,
  getCollection,
  normalizeDateValues,
  USERS_COLLECTION,
  trackMongoOperation,
  type SupportTicketAttachmentDocument,
  type SupportTicketMessageDocument,
} from './internal';
import { buildAvatarUrl } from '../avatars';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const TICKET_NUMBER_COUNTER_ID = 'support_ticket_number';
const INITIAL_TICKET_NUMBER = 1000;

function toPublicAttachment(doc: SupportTicketAttachmentDocument): SupportTicketAttachment {
  return {
    id: doc.id,
    ticketId: doc.ticketId,
    ...(doc.messageId ? { messageId: doc.messageId } : {}),
    uploadedByUuid: doc.uploadedByUuid,
    name: doc.name,
    mimeType: doc.mimeType,
    size: doc.size,
    deletedAt: doc.deletedAt ?? null,
    createdAt: doc.createdAt,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePaging(page?: number, pageSize?: number) {
  const safePage = Math.max(1, Math.floor(page ?? 1));
  const safePageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(pageSize ?? DEFAULT_PAGE_SIZE)));
  return { page: safePage, pageSize: safePageSize, skip: (safePage - 1) * safePageSize };
}

async function buildAvatarMap(uuids: Array<string | null | undefined>): Promise<Map<string, string | undefined>> {
  const unique = [...new Set(uuids.filter((u): u is string => typeof u === 'string' && u.length > 0))];
  if (unique.length === 0) return new Map();
  const users = await getCollection('users');
  trackMongoOperation('find', USERS_COLLECTION);
  const docs = await users
    .find({ uuid: { $in: unique } }, { projection: { uuid: 1, avatar: 1 } })
    .toArray();
  const map = new Map<string, string | undefined>();
  for (const doc of docs) {
    map.set(doc.uuid, buildAvatarUrl(doc));
  }
  return map;
}

async function hydrateTickets(tickets: SupportTicket[]): Promise<SupportTicket[]> {
  if (tickets.length === 0) return tickets;
  const avatars = await buildAvatarMap(tickets.flatMap((t) => [t.userUuid, t.assigneeUuid]));
  return tickets.map((ticket) => ({
    ...ticket,
    userAvatarUrl: avatars.get(ticket.userUuid),
    assigneeAvatarUrl: ticket.assigneeUuid ? (avatars.get(ticket.assigneeUuid) ?? null) : null,
  }));
}

export async function getNextSupportTicketNumber(): Promise<number> {
  const counters = await getCollection('supportCounters');
  trackMongoOperation('findOneAndUpdate', SUPPORT_COUNTERS_COLLECTION);
  const result = await counters.findOneAndUpdate(
    { _id: TICKET_NUMBER_COUNTER_ID },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  const seq = result?.seq ?? 1;
  return INITIAL_TICKET_NUMBER + seq;
}

export async function createSupportTicket(ticket: SupportTicket): Promise<SupportTicket> {
  const collection = await getCollection('supportTickets');
  const normalized = normalizeDateValues(ticket);
  trackMongoOperation('insertOne', SUPPORT_TICKETS_COLLECTION);
  await collection.insertOne(normalized);
  return normalized;
}

export async function getSupportTicketById(id: string): Promise<SupportTicket | null> {
  const collection = await getCollection('supportTickets');
  trackMongoOperation('findOne', SUPPORT_TICKETS_COLLECTION);
  const ticket = await collection.findOne({ id });
  if (!ticket) return null;
  const [hydrated] = await hydrateTickets([ticket]);
  return hydrated ?? ticket;
}

export async function updateSupportTicketById(
  id: string,
  updates: Partial<SupportTicket>,
): Promise<SupportTicket | null> {
  const collection = await getCollection('supportTickets');
  const normalized = normalizeDateValues({ ...updates, updatedAt: new Date() });
  trackMongoOperation('findOneAndUpdate', SUPPORT_TICKETS_COLLECTION);
  const updated = await collection.findOneAndUpdate(
    { id },
    { $set: normalized },
    { returnDocument: 'after' },
  );
  if (!updated) return null;
  const [hydrated] = await hydrateTickets([updated]);
  return hydrated ?? updated;
}

export async function deleteSupportTicketById(id: string): Promise<boolean> {
  const [tickets, messages, attachments] = await Promise.all([
    getCollection('supportTickets'),
    getCollection('supportTicketMessages'),
    getCollection('supportTicketAttachments'),
  ]);
  trackMongoOperation('deleteMany', SUPPORT_TICKET_MESSAGES_COLLECTION);
  await messages.deleteMany({ ticketId: id });
  trackMongoOperation('deleteMany', SUPPORT_TICKET_ATTACHMENTS_COLLECTION);
  await attachments.deleteMany({ ticketId: id });
  trackMongoOperation('deleteOne', SUPPORT_TICKETS_COLLECTION);
  const res = await tickets.deleteOne({ id });
  return res.deletedCount > 0;
}

export async function countOpenSupportTicketsForUser(userUuid: string): Promise<number> {
  const collection = await getCollection('supportTickets');
  trackMongoOperation('countDocuments', SUPPORT_TICKETS_COLLECTION);
  return collection.countDocuments({ userUuid, status: { $ne: 'closed' } });
}

export async function listSupportTicketsForUser(
  userUuid: string,
  query: SupportTicketListQuery = {},
): Promise<{ tickets: SupportTicket[]; total: number; page: number; pageSize: number; totalPages: number }> {
  const collection = await getCollection('supportTickets');
  const { page, pageSize, skip } = normalizePaging(query.page, query.pageSize);

  const filter: Filter<SupportTicket> = { userUuid };
  if (query.status === 'open') {
    filter.status = { $ne: 'closed' };
  } else if (query.status && query.status !== 'all') {
    filter.status = query.status;
  }

  trackMongoOperation('find', SUPPORT_TICKETS_COLLECTION);
  trackMongoOperation('countDocuments', SUPPORT_TICKETS_COLLECTION);
  const [tickets, total] = await Promise.all([
    collection.find(filter).sort({ lastMessageAt: -1 }).skip(skip).limit(pageSize).toArray(),
    collection.countDocuments(filter),
  ]);

  return {
    tickets: await hydrateTickets(tickets),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function listSupportTicketsForStaff(
  staffUuid: string,
  query: StaffTicketListQuery = {},
): Promise<{ tickets: SupportTicket[]; total: number; page: number; pageSize: number; totalPages: number }> {
  const collection = await getCollection('supportTickets');
  const { page, pageSize, skip } = normalizePaging(query.page, query.pageSize);

  const filter: Filter<SupportTicket> = {};
  const view = query.view ?? 'unassigned';

  if (view === 'unassigned') {
    filter.status = { $ne: 'closed' };
    filter.$or = [{ assigneeUuid: null }, { assigneeUuid: { $exists: false } }, { assigneeUuid: '' }];
  } else if (view === 'mine') {
    filter.status = { $ne: 'closed' };
    filter.assigneeUuid = staffUuid;
  } else if (view === 'closed') {
    filter.status = 'closed';
  }

  if (query.status) filter.status = query.status;
  if (query.label) filter.labels = query.label;
  if (query.priority) filter.priority = query.priority;
  if (query.assigneeUuid) filter.assigneeUuid = query.assigneeUuid;

  const q = query.q?.trim();
  if (q) {
    const numberMatch = q.match(/^#?(\d+)$/);
    const pattern = new RegExp(escapeRegex(q), 'i');
    const searchClause: Filter<SupportTicket>['$or'] = [
      { subject: pattern },
      { userUsername: pattern },
      ...(numberMatch ? [{ ticketNumber: Number.parseInt(numberMatch[1]!, 10) }] : []),
    ];
    if (filter.$or) {
      const existingOr = filter.$or;
      delete filter.$or;
      filter.$and = [{ $or: existingOr }, { $or: searchClause }];
    } else {
      filter.$or = searchClause;
    }
  }

  trackMongoOperation('find', SUPPORT_TICKETS_COLLECTION);
  trackMongoOperation('countDocuments', SUPPORT_TICKETS_COLLECTION);
  const sort: Record<string, 1 | -1> = view === 'closed'
    ? { closedAt: -1, lastMessageAt: -1 }
    : { priorityRank: -1, lastMessageAt: 1 };

  const [tickets, total] = await Promise.all([
    collection.find(filter).sort(sort).skip(skip).limit(pageSize).toArray(),
    collection.countDocuments(filter),
  ]);

  return {
    tickets: await hydrateTickets(tickets),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getStaffTicketsSummary(staffUuid: string): Promise<StaffTicketsSummary> {
  const collection = await getCollection('supportTickets');
  const openFilter: Filter<SupportTicket> = { status: { $ne: 'closed' } };
  const unassignedFilter: Filter<SupportTicket> = {
    status: { $ne: 'closed' },
    $or: [{ assigneeUuid: null }, { assigneeUuid: { $exists: false } }, { assigneeUuid: '' }],
  };
  const mineFilter: Filter<SupportTicket> = {
    status: { $ne: 'closed' },
    assigneeUuid: staffUuid,
  };
  const badgeFilter: Filter<SupportTicket> = {
    status: { $ne: 'closed' },
    $or: [
      { assigneeUuid: null },
      { assigneeUuid: { $exists: false } },
      { assigneeUuid: '' },
      { assigneeUuid: staffUuid },
    ],
  };

  trackMongoOperation('countDocuments', SUPPORT_TICKETS_COLLECTION);
  const [unassigned, assignedToMe, open, badgeCount] = await Promise.all([
    collection.countDocuments(unassignedFilter),
    collection.countDocuments(mineFilter),
    collection.countDocuments(openFilter),
    collection.countDocuments(badgeFilter),
  ]);

  return { unassigned, assignedToMe, open, badgeCount };
}

export async function createSupportTicketMessage(
  doc: SupportTicketMessageDocument,
): Promise<SupportTicketMessageDocument> {
  const collection = await getCollection('supportTicketMessages');
  const normalized = normalizeDateValues(doc);
  trackMongoOperation('insertOne', SUPPORT_TICKET_MESSAGES_COLLECTION);
  await collection.insertOne(normalized);
  return normalized;
}

export async function listTrailingSupportTicketEvents(
  ticketId: string,
  authorUuid: string,
  since: Date,
): Promise<SupportTicketMessageDocument[]> {
  const collection = await getCollection('supportTicketMessages');
  trackMongoOperation('find', SUPPORT_TICKET_MESSAGES_COLLECTION);
  const recent = await collection
    .find({ ticketId })
    .sort({ createdAt: -1 })
    .limit(20)
    .toArray();

  const trailing: SupportTicketMessageDocument[] = [];
  for (const doc of recent) {
    if (doc.kind !== 'event') break;
    if (doc.authorUuid !== authorUuid) break;
    if (doc.createdAt.getTime() < since.getTime()) break;
    trailing.push(doc);
  }
  return trailing;
}

export async function updateSupportTicketMessage(
  id: string,
  updates: Pick<SupportTicketMessageDocument, 'body' | 'createdAt' | 'eventMeta'>,
): Promise<void> {
  const collection = await getCollection('supportTicketMessages');
  trackMongoOperation('updateOne', SUPPORT_TICKET_MESSAGES_COLLECTION);
  await collection.updateOne({ id }, { $set: normalizeDateValues(updates) });
}

export async function getSupportTicketMessageById(
  id: string,
): Promise<SupportTicketMessageDocument | null> {
  const collection = await getCollection('supportTicketMessages');
  trackMongoOperation('findOne', SUPPORT_TICKET_MESSAGES_COLLECTION);
  return collection.findOne({ id });
}

export async function deleteSupportTicketMessageById(id: string): Promise<void> {
  const collection = await getCollection('supportTicketMessages');
  trackMongoOperation('deleteOne', SUPPORT_TICKET_MESSAGES_COLLECTION);
  await collection.deleteOne({ id });
}

export async function listSupportTicketMessages(
  ticketId: string,
  options: { includeInternal: boolean },
): Promise<SupportTicketMessage[]> {
  const [messagesCol, attachmentsCol] = await Promise.all([
    getCollection('supportTicketMessages'),
    getCollection('supportTicketAttachments'),
  ]);

  const filter: Filter<SupportTicketMessageDocument> = { ticketId };
  if (!options.includeInternal) filter.isInternalNote = false;

  trackMongoOperation('find', SUPPORT_TICKET_MESSAGES_COLLECTION);
  trackMongoOperation('find', SUPPORT_TICKET_ATTACHMENTS_COLLECTION);
  const [docs, attachmentDocs] = await Promise.all([
    messagesCol.find(filter).sort({ createdAt: 1 }).toArray(),
    attachmentsCol.find({ ticketId }).sort({ createdAt: 1 }).toArray(),
  ]);

  const byId = new Map(attachmentDocs.map((a) => [a.id, toPublicAttachment(a)]));
  const avatars = await buildAvatarMap(docs.map((doc) => doc.authorUuid));

  return docs.map((doc) => ({
    id: doc.id,
    ticketId: doc.ticketId,
    authorUuid: doc.authorUuid,
    authorUsername: doc.authorUsername,
    authorAvatarUrl: avatars.get(doc.authorUuid),
    authorRole: doc.authorRole,
    kind: doc.kind ?? 'message',
    parentMessageId: doc.parentMessageId ?? null,
    body: doc.body,
    isInternalNote: doc.isInternalNote,
    attachments: (doc.attachmentIds ?? [])
      .map((id) => byId.get(id))
      .filter((item): item is SupportTicketAttachment => Boolean(item)),
    createdAt: doc.createdAt,
  }));
}

export async function createSupportTicketAttachment(
  doc: SupportTicketAttachmentDocument,
): Promise<SupportTicketAttachment> {
  const collection = await getCollection('supportTicketAttachments');
  const normalized = normalizeDateValues(doc);
  trackMongoOperation('insertOne', SUPPORT_TICKET_ATTACHMENTS_COLLECTION);
  await collection.insertOne(normalized);
  return toPublicAttachment(normalized);
}

export async function getSupportTicketAttachmentById(
  id: string,
): Promise<SupportTicketAttachmentDocument | null> {
  const collection = await getCollection('supportTicketAttachments');
  trackMongoOperation('findOne', SUPPORT_TICKET_ATTACHMENTS_COLLECTION);
  return collection.findOne({ id });
}

export async function getSupportTicketAttachmentBytesUsed(ticketId: string): Promise<number> {
  const collection = await getCollection('supportTicketAttachments');
  trackMongoOperation('find', SUPPORT_TICKET_ATTACHMENTS_COLLECTION);
  const docs = await collection
    .find({ ticketId, deletedAt: null }, { projection: { size: 1 } })
    .toArray();
  return docs.reduce((sum, doc) => sum + (doc.size || 0), 0);
}

export async function getSupportTicketAttachmentsByIds(
  ids: readonly string[],
): Promise<SupportTicketAttachmentDocument[]> {
  if (ids.length === 0) return [];
  const collection = await getCollection('supportTicketAttachments');
  trackMongoOperation('find', SUPPORT_TICKET_ATTACHMENTS_COLLECTION);
  return collection.find({ id: { $in: [...ids] } }).toArray();
}

export async function bindSupportAttachmentsToMessage(
  ids: readonly string[],
  ticketId: string,
  messageId: string,
): Promise<void> {
  if (ids.length === 0) return;
  const collection = await getCollection('supportTicketAttachments');
  trackMongoOperation('updateMany', SUPPORT_TICKET_ATTACHMENTS_COLLECTION);
  await collection.updateMany(
    { id: { $in: [...ids] }, ticketId },
    { $set: { messageId } },
  );
}

export async function isAttachmentOnInternalNote(ticketId: string, attachmentId: string): Promise<boolean> {
  const collection = await getCollection('supportTicketMessages');
  trackMongoOperation('findOne', SUPPORT_TICKET_MESSAGES_COLLECTION);
  const doc = await collection.findOne(
    { ticketId, attachmentIds: attachmentId },
    { projection: { isInternalNote: 1 } },
  );
  return doc?.isInternalNote === true;
}

export async function listClosedTicketsPendingAttachmentPurge(
  cutoffDate: Date,
  limit = 50,
): Promise<SupportTicket[]> {
  const collection = await getCollection('supportTickets');
  trackMongoOperation('find', SUPPORT_TICKETS_COLLECTION);
  return collection
    .find({
      status: 'closed',
      closedAt: { $lte: cutoffDate },
      $or: [{ attachmentsPurgedAt: null }, { attachmentsPurgedAt: { $exists: false } }],
    })
    .limit(limit)
    .toArray();
}

export async function markTicketAttachmentsPurged(ticketId: string, now: Date): Promise<void> {
  const [tickets, attachments] = await Promise.all([
    getCollection('supportTickets'),
    getCollection('supportTicketAttachments'),
  ]);
  trackMongoOperation('updateMany', SUPPORT_TICKET_ATTACHMENTS_COLLECTION);
  await attachments.updateMany(
    { ticketId, $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
    { $set: { deletedAt: now } },
  );
  trackMongoOperation('updateOne', SUPPORT_TICKETS_COLLECTION);
  await tickets.updateOne(
    { id: ticketId },
    { $set: { attachmentsPurgedAt: now, updatedAt: now } },
  );
}
