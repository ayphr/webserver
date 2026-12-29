import type { PaginationMeta, PaginationQuery } from './pagination';
import type { PlanTier } from './plans';

export const SUPPORT_TICKET_LABELS = [
  'bug',
  'billing',
  'account',
  'device',
  'feature',
  'other',
] as const;

export type SupportTicketLabel = (typeof SUPPORT_TICKET_LABELS)[number];

export const SUPPORT_TICKET_LABEL_NAMES: Record<SupportTicketLabel, string> = {
  bug: 'Bug',
  billing: 'Billing',
  account: 'Account',
  device: 'Device',
  feature: 'Feature',
  other: 'Other',
};

export type SupportTicketStatus = 'open' | 'pending_user' | 'pending_staff' | 'closed';

export const SUPPORT_TICKET_STATUS_NAMES: Record<SupportTicketStatus, string> = {
  open: 'Open',
  pending_user: 'Awaiting user',
  pending_staff: 'Awaiting staff',
  closed: 'Closed',
};

export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export const SUPPORT_TICKET_PRIORITY_RANK: Record<SupportTicketPriority, number> = {
  low: 0,
  normal: 1,
  high: 2,
  urgent: 3,
};

export const SUPPORT_TICKET_PRIORITY_NAMES: Record<SupportTicketPriority, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};

export const SUPPORT_ATTACHMENT_MAX_FILES_PER_MESSAGE = 5;
export const SUPPORT_ATTACHMENT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const SUPPORT_ATTACHMENT_MAX_TICKET_BYTES = 25 * 1024 * 1024;
export const SUPPORT_ATTACHMENT_RETENTION_DAYS = 30;
export const SUPPORT_SUSPENDED_MAX_OPEN_TICKETS = 3;
export const SUPPORT_SUBJECT_MIN_LENGTH = 3;
export const SUPPORT_SUBJECT_MAX_LENGTH = 120;
export const SUPPORT_MESSAGE_MAX_LENGTH = 10_000;

export const SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
] as const;

export function isSupportTicketLabel(value: unknown): value is SupportTicketLabel {
  return typeof value === 'string' && (SUPPORT_TICKET_LABELS as readonly string[]).includes(value);
}

export function isSupportTicketStatus(value: unknown): value is SupportTicketStatus {
  return value === 'open' || value === 'pending_user' || value === 'pending_staff' || value === 'closed';
}

export function isSupportTicketPriority(value: unknown): value is SupportTicketPriority {
  return value === 'low' || value === 'normal' || value === 'high' || value === 'urgent';
}

export type SupportTicketAttachment = {
  id: string;
  ticketId: string;
  messageId?: string;
  uploadedByUuid: string;
  name: string;
  mimeType: string;
  size: number;
  deletedAt?: Date | null;
  createdAt: Date;
};

export type SupportTicketMessage = {
  id: string;
  ticketId: string;
  authorUuid: string;
  authorUsername: string;
  authorAvatarUrl?: string;
  authorRole: 'user' | 'staff';
  kind?: 'message' | 'event';
  parentMessageId?: string | null;
  body: string;
  isInternalNote: boolean;
  attachments: SupportTicketAttachment[];
  createdAt: Date;
};

export type SupportTicket = {
  id: string;
  ticketNumber: number;
  userUuid: string;
  userUsername: string;
  userAvatarUrl?: string;
  subject: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  priorityRank: number;
  planTier: PlanTier;
  labels: SupportTicketLabel[];
  assigneeUuid?: string | null;
  assigneeUsername?: string | null;
  assigneeAvatarUrl?: string | null;
  triagedAt?: Date | null;
  triagedByUuid?: string | null;
  lastMessageAt: Date;
  lastMessageByRole: 'user' | 'staff';
  closedAt?: Date | null;
  closedByUuid?: string | null;
  attachmentsPurgedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type SupportTicketDetail = {
  ticket: SupportTicket;
  messages: SupportTicketMessage[];
  attachmentBytesUsed: number;
};

export type SupportTicketListQuery = PaginationQuery & {
  status?: 'open' | 'closed' | 'all' | SupportTicketStatus;
};

export type StaffTicketView = 'unassigned' | 'mine' | 'all' | 'closed';

export type StaffTicketListQuery = PaginationQuery & {
  view?: StaffTicketView;
  status?: SupportTicketStatus;
  label?: SupportTicketLabel;
  priority?: SupportTicketPriority;
  assigneeUuid?: string;
  q?: string;
};

export type SupportTicketListPayload = {
  tickets: SupportTicket[];
} & PaginationMeta;

export type StaffTicketsSummary = {
  unassigned: number;
  assignedToMe: number;
  open: number;
  badgeCount: number;
};

export type CreateSupportTicketInput = {
  subject: string;
  body: string;
  attachmentIds?: string[];
};

export type CreateSupportMessageInput = {
  body: string;
  isInternalNote?: boolean;
  parentMessageId?: string | null;
  attachmentIds?: string[];
};

export type UpdateStaffTicketInput = {
  subject?: string;
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
  labels?: SupportTicketLabel[];
  assigneeUuid?: string | null;
};
