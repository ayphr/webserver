import {
  SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES,
  SUPPORT_ATTACHMENT_MAX_FILES_PER_MESSAGE,
  SUPPORT_ATTACHMENT_MAX_FILE_BYTES,
  type PlanTier,
  type SupportTicketPriority,
} from '@common';

export const SUPPORT_ATTACHMENT_ACCEPT = [
  ...SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES,
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.pdf',
  '.txt',
  '.md',
  '.csv',
  '.json',
].join(',');

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatSupportDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function planPriorityLabel(planTier: PlanTier): string | null {
  if (planTier === 'business') return 'Business';
  if (planTier === 'pro') return 'Pro';
  return null;
}

export function validatePendingFiles(existingCount: number, incoming: File[]): string | null {
  if (existingCount + incoming.length > SUPPORT_ATTACHMENT_MAX_FILES_PER_MESSAGE) {
    return `You can attach up to ${SUPPORT_ATTACHMENT_MAX_FILES_PER_MESSAGE} files per message.`;
  }
  const maxMb = Math.round(SUPPORT_ATTACHMENT_MAX_FILE_BYTES / (1024 * 1024));
  for (const file of incoming) {
    if (file.size <= 0) return `"${file.name}" is empty.`;
    if (file.size > SUPPORT_ATTACHMENT_MAX_FILE_BYTES) {
      return `"${file.name}" exceeds the ${maxMb} MB per-file limit.`;
    }
  }
  return null;
}

export function priorityBadgeClass(priority: SupportTicketPriority): string {
  if (priority === 'urgent') return 'support__badge support__badge--urgent';
  if (priority === 'high') return 'support__badge support__badge--high';
  return 'support__badge';
}
