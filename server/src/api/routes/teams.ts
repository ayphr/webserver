import { json, parsePositiveInt, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import {
  getTeamForUser,
  getTeamById,
  getTeamMembers,
  removeTeamMember as removeMember,
  updateTeamMemberRole as updateRole,
  countTeamAuditLogs,
  listTeamAuditLogs,
  canManageTeam,
  updateTeamName,
  createTeamInvite,
  getTeamInvites,
  getPendingInvitesForEmail,
  revokeTeamInvite,
  getTeamInviteByToken,
  acceptTeamInvite,
  getTeamSeatLimit,
  getTeamsForUser,
  getTeamsByIds,
  setActiveTeam,
  createTeamForUser,
  enforceTeamMemberLimit,
} from '../../lib/db/teams';
import {
  getTeamStats,
  isTeamStatsPeriod,
} from '../../lib/db/teamStats';
import { InviteAcceptanceError } from '../../lib/teamInviteService';
import {
  getSubscriptionPlans,
} from '../../lib/stripe';
import { CLIENT_URL, STRIPE_TRIAL_DAYS } from '../../env';
import { sendEmail } from '../../lib/email';
import { buildNotificationEmail, buildTeamInviteEmail } from '../../lib/email/templates';
import { createLogger } from '../../lib/logger';
import { getCollection } from '../../lib/db/internal';

const log = createLogger('teams');
import {
  getUserFromUuid,
  getUserFromUsername,
  getUserByEmail,
} from '../../lib/db/users';
import type { TeamRole, User } from '@common';
import { isTeamRole, isSubscriptionTier, isPurchasableTier, isBillingInterval } from '@common';
import { notifyUser } from '../../lib/notifications';
import { createTeamBillingPortal, createTeamCheckout, downgradeTeamToFree } from '../../lib/subscriptions';
import { getTeamMemberRole, toTeamMembers } from '../../lib/teamAccess';
import { deleteTeamOwnedRecords } from '../../lib/teamCascade';
import { subscriptionEventsTotal } from '../../lib/metrics';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';

const DEFAULT_AUDIT_PAGE_SIZE = 20;
const MAX_AUDIT_PAGE_SIZE = 100;

const handleTeamMe = requireAuth(async (_request, user: User) => {
  const team = await getTeamForUser(user);

  if (!team) {
    return json({ error: 'No team found' }, 404);
  }

  const members = await getTeamMembers(team.id);
  const mapped = toTeamMembers(members, team);

  return json({
    team,
    members: mapped,
    role: getTeamMemberRole(user, team),
  });
});

const handleTeamMembersList = requireAuth(async (_request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);

  const members = await getTeamMembers(team.id);
  const mapped = toTeamMembers(members, team);

  return json({ members: mapped });
});

const handleTeamMemberAdd = requireAuth(async (request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);
  if (!canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const body = await readJsonBody(request);
  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const uuid = typeof body?.uuid === 'string' ? body.uuid.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  const roleRaw = body?.role;
  const role: TeamRole = isTeamRole(roleRaw) ? roleRaw : 'member';

  if (!username && !uuid && !email) {
    return json({ error: 'username, uuid, or email is required' }, 400);
  }

  // Resolve target (if any) for validation.
  let target = uuid ? await getUserFromUuid(uuid) : username ? await getUserFromUsername(username) : null;
  if (!target && email) {
    target = await getUserByEmail(email);
  }

  if (target) {
    if (target.uuid === user.uuid) return json({ error: 'cannot add yourself' }, 400);
    const targetTeams = target.teamIds ?? (target.teamId ? [target.teamId] : []);
    if (targetTeams.includes(team.id)) return json({ error: 'user already belongs to this team' }, 409);
    if (targetTeams.length >= 3) return json({ error: 'user is already a member of 3 teams' }, 409);
  }

  const inviteEmail = target?.email ?? (email.includes('@') ? email : '');
  if (!inviteEmail) {
    return json({ error: 'a valid email is required to invite this user' }, 400);
  }

  const members = await getTeamMembers(team.id);
  const seatLimit = await getTeamSeatLimit(team, user);
  if (members.length >= seatLimit) {
    return json({ error: 'team member limit reached' }, 409);
  }

  const invite = await createTeamInvite({ team, actor: user, email: inviteEmail, role });

  // Send invite email (best effort).
  try {
    const isExistingUser = Boolean(target);
    const link = isExistingUser
      ? `${CLIENT_URL}/dashboard?invite=${invite.token}`
      : `${CLIENT_URL}/auth/register?invite=${invite.token}`;
    const emailContent = buildTeamInviteEmail({
      inviterUsername: user.username,
      inviteUrl: link,
      teamName: team.name,
    });
    await sendEmail({
      to: inviteEmail,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    });
  } catch {
    // ignore
  }

  if (target) {
    await notifyUser({
      userUuid: target.uuid,
      type: 'team_invite',
      title: `${user.username} invited you to join ${team.name ?? 'their team'}`,
      message: 'Open this notification to review and accept the invitation.',
      link: `/dashboard?invite=${encodeURIComponent(invite.token)}`,
    });
  }

  return json({ invite }, 201);
});

const handleTeamMemberRoleUpdate = requireAuth(async (request, user: User, params) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);
  if (team.managerUuid !== user.uuid) return json({ error: 'Forbidden' }, 403);

  const targetUuid = params.uuid;
  if (!targetUuid) return json({ error: 'user uuid is required' }, 400);

  const body = await readJsonBody(request);
  const roleRaw = body?.role;
  if (!isTeamRole(roleRaw)) return json({ error: 'invalid role' }, 400);

  const target = await getUserFromUuid(targetUuid);
  const targetTeams = target ? (target.teamIds ?? (target.teamId ? [target.teamId] : [])) : [];
  if (!target || !targetTeams.includes(team.id)) return json({ error: 'member not found' }, 404);
  if (target.uuid === team.managerUuid) {
    return json({ error: 'cannot change the team manager role' }, 400);
  }

  await updateRole({ team, actor: user, target, role: roleRaw });

  if (target.email) {
    try {
      const content = buildNotificationEmail({
        subject: `Your role in ${team.name ?? 'your team'} was updated`,
        heading: 'Team role updated',
        intro: `Your role in ${team.name ?? 'your team'} has been changed to ${roleRaw} by ${user.username}.`,
      });
      await sendEmail({
        to: target.email,
        subject: content.subject,
        html: content.html,
        text: content.text,
      });
    } catch (emailError) {
      log.warn({ error: emailError, teamId: team.id, targetUuid: target.uuid }, 'failed to send role update email');
    }
  }

  return json({ member: { uuid: target.uuid, username: target.username, role: roleRaw } });
});

const handleTeamMemberRemove = requireAuth(async (_request, user: User, params) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);

  const targetUuid = params.uuid;
  if (!targetUuid) return json({ error: 'user uuid is required' }, 400);
  const isSelf = targetUuid === user.uuid;
  if (team.managerUuid !== user.uuid && !isSelf) return json({ error: 'Forbidden' }, 403);
  if (targetUuid === team.managerUuid) return json({ error: 'the team manager cannot leave the team' }, 400);

  const target = await getUserFromUuid(targetUuid);
  const targetTeams = target ? (target.teamIds ?? (target.teamId ? [target.teamId] : [])) : [];
  if (!target || !targetTeams.includes(team.id)) return json({ error: 'member not found' }, 404);

  await removeMember({ team, actor: user, target });

  return json({ removed: true });
});

const handleTeamAuditLogs = requireAuth(async (request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);
  if (!canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const params = new URL(request.url).searchParams;
  const page = parsePositiveInt(params.get('page'), 1);
  const pageSize = Math.min(
    parsePositiveInt(params.get('pageSize'), DEFAULT_AUDIT_PAGE_SIZE),
    MAX_AUDIT_PAGE_SIZE,
  );
  const skip = (page - 1) * pageSize;

  const [logs, total] = await Promise.all([
    listTeamAuditLogs(team.id, { skip, limit: pageSize }),
    countTeamAuditLogs(team.id),
  ]);

  return json({
    logs,
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  });
});


const handleTeamInvitesList = requireAuth(async (_request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);
  if (!canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const invites = await getTeamInvites(team.id);
  return json({ invites });
});

const handleTeamInviteRevoke = requireAuth(async (_request, user: User, params) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);
  if (!canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const inviteId = params.id;
  if (!inviteId) return json({ error: 'invite id is required' }, 400);

  const revoked = await revokeTeamInvite(team.id, inviteId);
  if (!revoked) return json({ error: 'not found' }, 404);

  return json({ revoked: true });
});

const handleTeamInviteAccept = requireAuth(async (request, user: User) => {
  const body = await readJsonBody(request);
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  if (!token) return json({ error: 'token is required' }, 400);

  const invite = await getTeamInviteByToken(token);
  if (!invite) return json({ error: 'invalid invite' }, 404);
  if (invite.acceptedAt) return json({ error: 'invite already used' }, 409);
  if (invite.expiresAt.getTime() <= Date.now()) return json({ error: 'invite expired' }, 410);
  if (invite.email !== (user.email ?? '').toLowerCase()) {
    return json({ error: 'invite email does not match your account' }, 403);
  }

  // Ensure not already in 3 teams.
  const currentTeams = user.teamIds ?? (user.teamId ? [user.teamId] : []);
  if (currentTeams.length >= 3 && !currentTeams.includes(invite.teamId)) {
    return json({ error: 'already a member of 3 teams' }, 409);
  }

  try {
    await acceptTeamInvite({ invite, user });
  } catch (error) {
    // The guarded claim can still fail after the pre-checks above when two
    // requests race or a seat is taken concurrently. Keep the public API
    // errors consistent with those pre-checks.
    if (error instanceof InviteAcceptanceError) {
      switch (error.code) {
        case 'already_used':
          return json({ error: 'invite already used' }, 409);
        case 'expired':
          return json({ error: 'invite expired' }, 410);
        case 'email_mismatch':
          return json({ error: 'invite email does not match your account' }, 403);
        case 'team_limit':
          return json({ error: 'already a member of 3 teams' }, 409);
        case 'seat_limit':
          return json({ error: 'team has no available seats' }, 409);
        case 'team_not_found':
          return json({ error: 'invalid invite' }, 404);
      }
    }
    throw error;
  }

  return json({ accepted: true });
});



const handlePendingTeamInvites = requireAuth(async (_request, user: User) => {
  if (!user.email) return json({ invites: [] });
  const invites = await getPendingInvitesForEmail(user.email);
  const teams = await getTeamsByIds(invites.map((invite) => invite.teamId));
  const names = new Map(teams.map((team) => [team.id, team.name]));
  const enriched = invites.map((invite) => ({ ...invite, teamName: names.get(invite.teamId) }));
  return json({ invites: enriched });
});


const handleTeamUpdate = requireAuth(async (request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);
  if (!canManageTeam(user, team)) return json({ error: 'Forbidden' }, 403);

  const body = await readJsonBody(request);
  const nameRaw = body?.name;
  if (typeof nameRaw !== 'string') return json({ error: 'name is required' }, 400);
  const name = nameRaw.trim();
  if (!name) return json({ error: 'name is required' }, 400);
  if (name.length > 64) return json({ error: 'name is too long' }, 400);

  const updated = await updateTeamName(team, user, name);
  return json({ team: updated });
});

const handleTeamDelete = requireAuth(async (_request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);
  if (team.managerUuid !== user.uuid) return json({ error: 'Forbidden' }, 403);
  const members = await getTeamMembers(team.id);
  await deleteTeamOwnedRecords(team.id);
  // Remove team from all members.
  const users = await getCollection('users');
  await users.updateMany({ teamIds: team.id }, { $pull: { teamIds: team.id }, $unset: { [`teamRoles.${team.id}`]: '' } });
  await users.updateMany({ teamId: team.id }, { $unset: { teamId: '', teamRole: '' } });
  const teams = await getCollection('teams');
  await teams.deleteOne({ id: team.id });
  // switch user to another team if available
  const remaining = (user.teamIds ?? []).filter((id) => id !== team.id);
  const nextTeamId = remaining[0];
  if (nextTeamId) await setActiveTeam(user.uuid, nextTeamId);

  const teamLabel = team.name ?? 'Your team';
  const emailContent = buildNotificationEmail({
    subject: `${teamLabel} was deleted on Ayphr`,
    heading: 'Team deleted',
    intro: `${teamLabel} has been deleted by ${user.username}.`,
    lines: ['You will no longer have access to devices, locations, or shared credits from this team.'],
  });
  await Promise.allSettled(
    members
      .filter((member) => Boolean(member.email))
      .map((member) =>
        sendEmail({
          to: member.email!,
          subject: emailContent.subject,
          html: emailContent.html,
          text: emailContent.text,
        }).catch((error) => {
          log.warn({ error, teamId: team.id, userUuid: member.uuid }, 'failed to send team deleted email');
        }),
      ),
  );

  return json({ deleted: true });
});

const handleListMyTeams = requireAuth(async (_request, user: User) => {
  const teams = await getTeamsForUser(user);
  return json({ teams });
});

const handleSwitchTeam = requireAuth(async (request, user: User) => {
  const body = await readJsonBody(request);
  const teamId = typeof body?.teamId === 'string' ? body.teamId.trim() : '';
  if (!teamId) return json({ error: 'team id is required' }, 400);
  try {
    await setActiveTeam(user.uuid, teamId);
  } catch {
    return json({ error: 'not a member of this team' }, 403);
  }
  const team = await getTeamById(teamId);
  return json({ team });
});

const handleCreateTeam = requireAuth(async (request, user: User) => {
  const body = await readJsonBody(request);
  const name = typeof body?.name === 'string' ? body.name.trim() : undefined;
  const current = await getTeamsForUser(user);
  if (current.length >= 3) return json({ error: 'team limit reached' }, 409);
  const team = await createTeamForUser(user.uuid, name);
  if (!team) return json({ error: 'failed to create team' }, 500);
  return json({ team }, 201);
});

const handleTeamSubscription = requireAuth(async (_request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);
  const plans = await getSubscriptionPlans();
  const trialsEnabled = await isFeatureFlagEnabled('billing.trialsEnabled', { team, user });
  return json({ team, plans, trialDays: trialsEnabled ? STRIPE_TRIAL_DAYS : 0 });
});

const handleTeamSubscriptionCheckout = requireAuth(async (request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) {
    subscriptionEventsTotal.inc({ event: 'checkout_failed', result: 'invalid' });
    return json({ error: 'No team found' }, 404);
  }
  if (!(await isFeatureFlagEnabled('billing.checkoutEnabled', { team, user }))) {
    return featureFlagDisabledResponse('billing.checkoutEnabled');
  }
  if (!canManageTeam(user, team)) {
    subscriptionEventsTotal.inc({ event: 'checkout_failed', result: 'forbidden' });
    return json({ error: 'Forbidden' }, 403);
  }

  const body = await readJsonBody(request);
  const tier = body?.tier;
  const interval = body?.interval;
  if (!isSubscriptionTier(tier)) {
    subscriptionEventsTotal.inc({ event: 'checkout_failed', result: 'invalid' });
    return json({ error: 'select a valid plan' }, 400);
  }
  if (!isPurchasableTier(tier)) {
    subscriptionEventsTotal.inc({ event: 'checkout_failed', result: 'invalid' });
    return json({ error: 'This plan is not available for purchase' }, 400);
  }
  if (!isBillingInterval(interval)) {
    subscriptionEventsTotal.inc({ event: 'checkout_failed', result: 'invalid' });
    return json({ error: 'interval must be "month" or "year"' }, 400);
  }

  const result = await createTeamCheckout(team, user, tier, interval);
  if (result.kind === 'unavailable') {
    subscriptionEventsTotal.inc({ event: 'checkout_failed', result: 'unavailable' });
    return json({ error: 'Stripe is not configured' }, 503);
  }
  if (result.kind === 'failed') {
    subscriptionEventsTotal.inc({ event: 'checkout_failed', result: 'failed' });
    return json({ error: 'Failed to create checkout session' }, 502);
  }
  subscriptionEventsTotal.inc({ event: 'checkout_started', result: 'success' });
  return json({ url: result.url });
});

const handleTeamPlanFree = requireAuth(async (_request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) {
    subscriptionEventsTotal.inc({ event: 'auto_renew_disabled', result: 'invalid' });
    return json({ error: 'No team found' }, 404);
  }
  if (!canManageTeam(user, team)) {
    subscriptionEventsTotal.inc({ event: 'auto_renew_disabled', result: 'forbidden' });
    return json({ error: 'Forbidden' }, 403);
  }
  const updatedTeam = await downgradeTeamToFree(team);
  if (!updatedTeam) {
    subscriptionEventsTotal.inc({ event: 'auto_renew_disabled', result: 'failed' });
    return json({ error: 'Unable to cancel the current Stripe subscription' }, 502);
  }
  // Successful cancellation is recorded by downgradeTeamToFree.
  await enforceTeamMemberLimit(updatedTeam, { reason: 'team downgraded to free' });
  return json({ team: updatedTeam });
});

const handleTeamSubscriptionPortal = requireAuth(async (_request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) {
    subscriptionEventsTotal.inc({ event: 'portal_failed', result: 'invalid' });
    return json({ error: 'No team found' }, 404);
  }
  if (!canManageTeam(user, team)) {
    subscriptionEventsTotal.inc({ event: 'portal_failed', result: 'forbidden' });
    return json({ error: 'Forbidden' }, 403);
  }
  const result = await createTeamBillingPortal(team);
  if (result.kind === 'missing') {
    subscriptionEventsTotal.inc({ event: 'portal_failed', result: 'invalid' });
    return json({ error: 'No billing account found' }, 404);
  }
  if (result.kind === 'unavailable') {
    subscriptionEventsTotal.inc({ event: 'portal_failed', result: 'unavailable' });
    return json({ error: 'Stripe is not configured' }, 503);
  }
  if (result.kind === 'failed') {
    subscriptionEventsTotal.inc({ event: 'portal_failed', result: 'failed' });
    return json({ error: 'Failed to create billing portal session' }, 502);
  }
  subscriptionEventsTotal.inc({ event: 'portal_opened', result: 'success' });
  return json({ url: result.url });
});

const handleTeamStats = requireAuth(async (request, user: User) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);

  const params = new URL(request.url).searchParams;
  const periodRaw = params.get('period') ?? 'year';
  const period = isTeamStatsPeriod(periodRaw) ? periodRaw : 'year';
  const timezone = params.get('timezone') ?? undefined;

  const stats = await getTeamStats(team, period, timezone);
  return json(stats);
});

export {
  handleTeamStats,
  handleTeamMe,
  handleTeamUpdate,
  handleTeamDelete,
  handleTeamMembersList,
  handleTeamMemberAdd,
  handleTeamMemberRoleUpdate,
  handleTeamMemberRemove,
  handleTeamAuditLogs,
  handleTeamInvitesList,
  handleTeamInviteRevoke,
  handleTeamInviteAccept,
  handlePendingTeamInvites,
  handleListMyTeams,
  handleSwitchTeam,
  handleCreateTeam,
  handleTeamSubscription,
  handleTeamSubscriptionCheckout,
  handleTeamPlanFree,
  handleTeamSubscriptionPortal,
};
