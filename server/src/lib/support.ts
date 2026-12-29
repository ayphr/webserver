import { randomUUID } from 'node:crypto';
import {
  PLAN_NAMES,
  SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES,
  SUPPORT_ATTACHMENT_RETENTION_DAYS,
  SUPPORT_TICKET_PRIORITY_RANK,
  getPlanFeatures,
  type PlanTier,
  type SupportTicket,
  type SupportTicketPriority,
  type Team,
  type User,
} from '@common';
import { CLIENT_URL } from '../env';
import { getUserFromUuid, getUsersByRole } from './db';
import { getTeamsForUser } from './db/teams';
import {
  listClosedTicketsPendingAttachmentPurge,
  markTicketAttachmentsPurged,
} from './db/support';
import { buildSupportEmail, sendEmail } from './email';
import { createLogger } from './logger';
import { notifyUser } from './notifications';
import { deleteObjectsByPrefix, objectStorageConfigured } from './objectStorage';

const log = createLogger('support');

const PLAN_TIER_ORDER: Record<PlanTier, number> = {
  free: 0,
  plus: 1,
  pro: 2,
  business: 3,
};

function isPaidActiveTeam(team: Team): boolean {
  if (team.tier === 'free') return false;
  // Paid active subscriptions only (exclude free trials, canceled, unpaid, etc.).
  if (team.subscriptionStatus === 'trialing') return false;
  if (team.subscriptionStatus === 'active') return true;
  if (!team.subscriptionStatus && team.gifted) return true;
  return false;
}

/**
 * Resolves the highest paid active plan tier across all teams a user belongs to.
 * Trialing teams are excluded per support policy.
 */
export async function resolveUserSupportPlan(user: User): Promise<{
  planTier: PlanTier;
  priority: SupportTicketPriority;
  priorityRank: number;
}> {
  const teams = await getTeamsForUser(user);
  let bestTier: PlanTier = 'free';

  for (const team of teams) {
    if (!isPaidActiveTeam(team)) continue;
    if (PLAN_TIER_ORDER[team.tier] > PLAN_TIER_ORDER[bestTier]) {
      bestTier = team.tier;
    }
  }

  const priority = getPlanFeatures(bestTier).supportPriority;
  return {
    planTier: bestTier,
    priority,
    priorityRank: SUPPORT_TICKET_PRIORITY_RANK[priority],
  };
}

export function isAllowedSupportAttachmentMimeType(mimeType: string): boolean {
  const normalized = mimeType.trim().toLowerCase();
  return (SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES as readonly string[]).includes(normalized);
}

export function buildSupportAttachmentObjectName(ticketId: string, attachmentId: string): string {
  return `support-attachments/${ticketId}/${attachmentId}`;
}

export function buildSupportAttachmentPrefix(ticketId: string): string {
  return `support-attachments/${ticketId}/`;
}

function previewText(body: string, maxLength = 240): string {
  const collapsed = body.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, maxLength - 1).trimEnd()}…`;
}

function ticketBadgeText(ticket: SupportTicket): string | undefined {
  if (ticket.planTier === 'business') return 'Business · Urgent priority';
  if (ticket.planTier === 'pro') return 'Pro · High priority';
  return undefined;
}

async function notifyAndEmailRecipient(params: {
  userUuid: string;
  title: string;
  message: string;
  link: string;
  emailSubject: string;
  emailHeading: string;
  emailIntro: string;
  ticket: SupportTicket;
  preview?: string;
}): Promise<void> {
  await notifyUser({
    userUuid: params.userUuid,
    type: 'support',
    title: params.title,
    message: params.message,
    link: params.link,
  });

  try {
    const recipient = await getUserFromUuid(params.userUuid);
    if (!recipient?.email || !recipient.emailVerifiedAt) return;
    const ctaUrl = `${CLIENT_URL}${params.link}`;
    const email = buildSupportEmail({
      subject: params.emailSubject,
      heading: params.emailHeading,
      intro: params.emailIntro,
      ticketNumber: params.ticket.ticketNumber,
      ticketSubject: params.ticket.subject,
      priorityLabel: ticketBadgeText(params.ticket),
      preview: params.preview,
      ctaLabel: 'View ticket',
      ctaUrl,
    });
    void sendEmail({
      to: recipient.email,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
  } catch (error) {
    log.warn({ error, userUuid: params.userUuid, ticketId: params.ticket.id }, 'failed to send support email');
  }
}

export async function notifyStaffOfNewTicket(ticket: SupportTicket, body: string): Promise<void> {
  const staff = await getUsersByRole('staff');
  const link = `/dashboard/tickets?ticket=${encodeURIComponent(ticket.id)}`;
  const planSuffix = ticket.planTier === 'business' || ticket.planTier === 'pro'
    ? ` (${PLAN_NAMES[ticket.planTier]})`
    : '';
  const title = `New support ticket #${ticket.ticketNumber}${planSuffix}`;
  const preview = previewText(body);

  await Promise.all(
    staff
      .filter((member) => member.uuid !== ticket.userUuid)
      .map((member) =>
        notifyAndEmailRecipient({
          userUuid: member.uuid,
          title,
          message: `${ticket.userUsername}: ${ticket.subject}`,
          link,
          emailSubject: `[#${ticket.ticketNumber}] New ticket: ${ticket.subject}`,
          emailHeading: title,
          emailIntro: `${ticket.userUsername} opened a new support ticket.`,
          ticket,
          preview,
        }),
      ),
  );
}

export async function notifyStaffOfAssignment(
  ticket: SupportTicket,
  assigneeUuid: string,
  assignedByUsername: string,
): Promise<void> {
  const link = `/dashboard/tickets?ticket=${encodeURIComponent(ticket.id)}`;
  await notifyAndEmailRecipient({
    userUuid: assigneeUuid,
    title: `Ticket #${ticket.ticketNumber} assigned to you`,
    message: `${assignedByUsername} assigned "${ticket.subject}" to you.`,
    link,
    emailSubject: `[#${ticket.ticketNumber}] Assigned to you: ${ticket.subject}`,
    emailHeading: `Ticket #${ticket.ticketNumber} assigned`,
    emailIntro: `${assignedByUsername} assigned this support ticket to you.`,
    ticket,
  });
}

export async function notifyStaffOfUserReply(
  ticket: SupportTicket,
  actorUsername: string,
  body: string,
): Promise<void> {
  const link = `/dashboard/tickets?ticket=${encodeURIComponent(ticket.id)}`;
  const preview = previewText(body);
  const recipients = ticket.assigneeUuid
    ? [ticket.assigneeUuid]
    : (await getUsersByRole('staff')).map((s) => s.uuid);

  await Promise.all(
    recipients
      .filter((uuid) => uuid !== ticket.userUuid)
      .map((uuid) =>
        notifyAndEmailRecipient({
          userUuid: uuid,
          title: `New reply on ticket #${ticket.ticketNumber}`,
          message: `${actorUsername}: ${previewText(body, 100)}`,
          link,
          emailSubject: `[#${ticket.ticketNumber}] New reply: ${ticket.subject}`,
          emailHeading: `New reply on #${ticket.ticketNumber}`,
          emailIntro: `${actorUsername} replied to the support ticket.`,
          ticket,
          preview,
        }),
      ),
  );
}

export async function notifyAssigneeOfInternalNote(
  ticket: SupportTicket,
  authorUuid: string,
  authorUsername: string,
  body: string,
): Promise<void> {
  if (!ticket.assigneeUuid || ticket.assigneeUuid === authorUuid) return;
  const link = `/dashboard/tickets?ticket=${encodeURIComponent(ticket.id)}`;
  const preview = previewText(body);

  await notifyAndEmailRecipient({
    userUuid: ticket.assigneeUuid,
    title: `Internal note on ticket #${ticket.ticketNumber}`,
    message: `${authorUsername}: ${previewText(body, 100)}`,
    link,
    emailSubject: `[#${ticket.ticketNumber}] Internal note: ${ticket.subject}`,
    emailHeading: `Internal note on #${ticket.ticketNumber}`,
    emailIntro: `${authorUsername} added an internal note to a ticket assigned to you.`,
    ticket,
    preview,
  });
}

export async function notifyUserOfStaffReply(
  ticket: SupportTicket,
  staffUsername: string,
  body: string,
): Promise<void> {
  const link = `/dashboard/support?ticket=${encodeURIComponent(ticket.id)}`;
  const preview = previewText(body);

  await notifyAndEmailRecipient({
    userUuid: ticket.userUuid,
    title: `Reply on support ticket #${ticket.ticketNumber}`,
    message: `${staffUsername}: ${previewText(body, 100)}`,
    link,
    emailSubject: `[#${ticket.ticketNumber}] Reply from Ayphr Support: ${ticket.subject}`,
    emailHeading: `New reply on ticket #${ticket.ticketNumber}`,
    emailIntro: `${staffUsername} from Ayphr Support replied to your ticket.`,
    ticket,
    preview,
  });
}

export async function notifyUserOfTicketClosed(
  ticket: SupportTicket,
  closedByUsername: string,
): Promise<void> {
  const link = `/dashboard/support?ticket=${encodeURIComponent(ticket.id)}`;

  await notifyAndEmailRecipient({
    userUuid: ticket.userUuid,
    title: `Support ticket #${ticket.ticketNumber} closed`,
    message: `${closedByUsername} closed "${ticket.subject}".`,
    link,
    emailSubject: `[#${ticket.ticketNumber}] Ticket closed: ${ticket.subject}`,
    emailHeading: `Ticket #${ticket.ticketNumber} closed`,
    emailIntro: `${closedByUsername} closed your support ticket. Closed tickets cannot be reopened — open a new ticket if you need more help.`,
    ticket,
  });
}

export function newSupportId(): string {
  return randomUUID();
}

export async function purgeExpiredSupportAttachments(now = new Date()): Promise<number> {
  if (!objectStorageConfigured()) return 0;
  const cutoff = new Date(now.getTime() - SUPPORT_ATTACHMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const tickets = await listClosedTicketsPendingAttachmentPurge(cutoff, 50);
  let purgedCount = 0;

  for (const ticket of tickets) {
    try {
      await deleteObjectsByPrefix(buildSupportAttachmentPrefix(ticket.id));
      await markTicketAttachmentsPurged(ticket.id, now);
      purgedCount += 1;
    } catch (error) {
      log.warn({ error, ticketId: ticket.id }, 'failed to purge expired support ticket attachments');
    }
  }

  if (purgedCount > 0) {
    log.info({ purgedCount }, 'purged expired support ticket attachments');
  }
  return purgedCount;
}
