import type Stripe from 'stripe';
import { getCreditPeriodStart, PLAN_NAMES, type BillingInterval, type PaidSubscriptionStatus, type Team } from '@common';
import { CLIENT_URL } from '../env';
import {
  clearUserTeamMembership,
  getTeamById,
  getTeamMembers,
} from './db/teams';
import { resetSmsUsage } from './db/smsUsage';
import { getUserFromUuid } from './db/users';
import { getCollection, trackMongoOperation, TEAMS_COLLECTION } from './db/internal';
import { logTeamAudit } from './teamAuditService';
import { notifyUser } from './notifications';
import { buildBillingEmail, buildNotificationEmail, sendEmail, type BillingEmailParams } from './email';
import { createLogger } from './logger';
import { getExtraUserCount, getTeamSeatLimit } from './teamBillingPolicy';
import {
  getBaseSubscriptionItem,
  getBillingIntervalFromStripeSubscription,
  resolveTierFromStripeSubscription,
  syncExtraUserAddonQuantity,
} from './stripe';
import { publishDataUpdateToScope } from './dataRealtime';

const log = createLogger('team-billing');
const TIER_ORDER: Record<string, number> = { free: 0, plus: 1, pro: 2, business: 3 };
const TRIAL_ENDING_WINDOW_MS = 24 * 60 * 60 * 1000;

function billingSettingsUrl(): string {
  return `${CLIENT_URL}/dashboard/team?tab=settings`;
}

async function sendManagerBillingEmail(team: Team, emailParams: BillingEmailParams): Promise<void> {
  try {
    const manager = await getUserFromUuid(team.managerUuid);
    if (!manager?.email) return;
    const content = buildBillingEmail(emailParams);
    await sendEmail({
      to: manager.email,
      subject: content.subject,
      html: content.html,
      text: content.text,
    });
  } catch (error) {
    log.warn({ error, teamId: team.id, subject: emailParams.subject }, 'failed to send team billing email');
  }
}

export async function syncTeamStripeSubscription(teamId: string, subscription: Stripe.Subscription): Promise<void> {
  const previous = await getTeamById(teamId);
  const teams = await getCollection('teams');
  const tier = resolveTierFromStripeSubscription(subscription);
  const item = getBaseSubscriptionItem(subscription);
  const interval: BillingInterval | undefined = getBillingIntervalFromStripeSubscription(subscription);
  const trialEnd = typeof subscription.trial_end === 'number' && subscription.trial_end > 0
    ? new Date(subscription.trial_end * 1000)
    : undefined;
  const trialConverted = previous?.subscriptionStatus === 'trialing' && subscription.status === 'active';

  const $set: Record<string, unknown> = {
    ...(tier ? { tier } : {}),
    subscriptionStatus: subscription.status as PaidSubscriptionStatus,
    stripeCustomerId: typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id,
    stripeSubscriptionId: subscription.id,
    ...(interval ? { billingInterval: interval } : {}),
    ...(item?.current_period_end ? { currentPeriodEnd: new Date(item.current_period_end * 1000) } : {}),
    ...(trialEnd ? { trialEnd } : {}),
    ...(trialConverted ? { 'credits.monthlyUsed': 0, 'credits.periodStart': getCreditPeriodStart(new Date()) } : {}),
    updatedAt: new Date(),
  };
  const $unset: Record<string, ''> = {};
  if (!trialEnd) {
    $unset.trialEnd = '';
    $unset.trialEndingEmailFor = '';
  }
  if (trialConverted) {
    $unset['credits.lowCreditsNotifiedPeriod'] = '';
    $unset['credits.lowCreditsNotifiedLevel'] = '';
  }

  trackMongoOperation('updateOne', TEAMS_COLLECTION);
  await teams.updateOne(
    { id: teamId },
    Object.keys($unset).length > 0 ? { $set, $unset } : { $set },
  );

  if (trialConverted) {
    await resetSmsUsage(teamId);
    publishDataUpdateToScope(teamId, 'credits');
    publishDataUpdateToScope(teamId, 'integrations');
  }

  const updated = await getTeamById(teamId);
  if (updated) {
    // Email manager when an existing subscription changes tier or billing interval.
    if (previous?.stripeSubscriptionId === subscription.id) {
      const tierChanged = Boolean(tier && previous.tier !== tier);
      const intervalChanged = Boolean(interval && previous.billingInterval && previous.billingInterval !== interval);
      if (tierChanged || intervalChanged) {
        const prevPlan = PLAN_NAMES[previous.tier] ?? previous.tier;
        const nextPlan = PLAN_NAMES[updated.tier] ?? updated.tier;
        const prevIntervalLabel = previous.billingInterval === 'year' ? 'Yearly' : previous.billingInterval === 'month' ? 'Monthly' : undefined;
        const nextIntervalLabel = updated.billingInterval === 'year' ? 'Yearly' : updated.billingInterval === 'month' ? 'Monthly' : undefined;
        const upgraded = (TIER_ORDER[updated.tier] ?? 0) > (TIER_ORDER[previous.tier] ?? 0);
        const downgraded = (TIER_ORDER[updated.tier] ?? 0) < (TIER_ORDER[previous.tier] ?? 0);

        const details = [{ label: 'Plan', value: tierChanged ? `${prevPlan} → ${nextPlan}` : nextPlan }];
        if (intervalChanged && prevIntervalLabel && nextIntervalLabel) {
          details.push({ label: 'Billing cycle', value: `${prevIntervalLabel} → ${nextIntervalLabel}` });
        } else if (nextIntervalLabel) {
          details.push({ label: 'Billing cycle', value: nextIntervalLabel });
        }

        const heading = upgraded
          ? `Upgraded to ${nextPlan}`
          : downgraded
            ? `Changed to ${nextPlan}`
            : 'Billing cycle updated';
        const intro = upgraded
          ? `Your team has been upgraded from ${prevPlan} to ${nextPlan}.`
          : downgraded
            ? `Your team has changed from ${prevPlan} to ${nextPlan}.`
            : `Your team's billing cycle has been updated to ${nextIntervalLabel?.toLowerCase() ?? 'your new schedule'}.`;

        await sendManagerBillingEmail(updated, {
          subject: `Your Ayphr plan was updated: ${heading}`,
          heading,
          intro,
          details,
          ctaLabel: 'Manage billing',
          ctaUrl: billingSettingsUrl(),
        });
      }
    }

    await enforceTeamMemberLimit(updated, { reason: 'Stripe subscription plan change' });
    await syncTeamMemberSubscriptions(updated);
  }
}

export async function clearTeamStripeSubscription(teamId: string, stripeSubscriptionId?: string): Promise<void> {
  const teams = await getCollection('teams');
  const filter = stripeSubscriptionId ? { id: teamId, stripeSubscriptionId } : { id: teamId };
  trackMongoOperation('updateOne', TEAMS_COLLECTION);
  await teams.updateOne(
    filter,
    {
      $set: { tier: 'free', subscriptionStatus: 'canceled', updatedAt: new Date() },
      $unset: {
        stripeSubscriptionId: '',
        seats: '',
        billingInterval: '',
        currentPeriodEnd: '',
        trialEnd: '',
        trialEndingEmailFor: '',
      },
    },
  );

  const updated = await getTeamById(teamId);
  if (updated) {
    await enforceTeamMemberLimit(updated, { reason: 'Stripe subscription canceled or downgraded' });
    await syncTeamMemberSubscriptions(updated);
  }
}

export async function syncTeamMemberSubscriptions(team: Team): Promise<void> {
  const members = await getTeamMembers(team.id);
  const seats = Math.max(1, members.length);
  if (!team.stripeSubscriptionId) return;

  const previousExtraUsers = getExtraUserCount(team, team.seats ?? 1);
  const extraUsers = getExtraUserCount(team, seats);
  try {
    await syncExtraUserAddonQuantity(team.stripeSubscriptionId, extraUsers);
    if (team.seats !== seats) {
      const teams = await getCollection('teams');
      trackMongoOperation('updateOne', TEAMS_COLLECTION);
      await teams.updateOne({ id: team.id }, { $set: { seats, updatedAt: new Date() } });
    }

    if (extraUsers !== previousExtraUsers && extraUsers > 0) {
      const rate = team.billingInterval === 'year' ? 'A$60/year' : 'A$5/month';
      const totalExtra = team.billingInterval === 'year'
        ? `A$${extraUsers * 60}/year`
        : `A$${extraUsers * 5}/month`;
      const started = previousExtraUsers === 0;
      await sendManagerBillingEmail(team, {
        subject: started
          ? 'Extra-seat billing started on your Ayphr Business plan'
          : 'Extra-seat billing updated on your Ayphr Business plan',
        heading: started ? 'Extra seats added' : 'Extra seats updated',
        intro: started
          ? `${team.name ?? 'Your team'} now has ${seats} members, which exceeds the 15 included seats on Business. Extra-seat billing has started at ${rate} per additional seat.`
          : `${team.name ?? 'Your team'} now has ${seats} members (${extraUsers} extra seat${extraUsers === 1 ? '' : 's'} above the 15 included on Business).`,
        details: [
          { label: 'Total members', value: String(seats) },
          { label: 'Extra seats', value: `${extraUsers} × ${rate}` },
          { label: 'Estimated add-on', value: totalExtra },
        ],
        ctaLabel: 'Manage team & billing',
        ctaUrl: billingSettingsUrl(),
      });
    }
  } catch (error) {
    // Best effort: billing quantity is reconciled by the next Stripe event.
    log.warn({ error, teamId: team.id, extraUsers }, 'failed to sync extra-user addon quantity');
  }
}

/**
 * Explicit policy: when a paid team drops below its member count, the newest
 * non-manager members are removed immediately to match the plan's seat limit.
 * The manager is never removed. Every removal is audited and the affected user
 * is notified so the change is never silent.
 */
export const DOWNGRADE_REMOVAL_POLICY =
  'newest non-manager members are removed on downgrade until the plan seat limit is met';

export type MemberLimitRemovalDeps = {
  getMembers: typeof getTeamMembers;
  removeMembership: typeof clearUserTeamMembership;
  logAudit: typeof logTeamAudit;
  notify: typeof notifyUser;
  sendEmail?: typeof sendEmail;
};

const defaultRemovalDeps: MemberLimitRemovalDeps = {
  getMembers: getTeamMembers,
  removeMembership: clearUserTeamMembership,
  logAudit: logTeamAudit,
  notify: notifyUser,
  sendEmail,
};

export async function enforceTeamMemberLimit(
  team: Team,
  options: { reason?: string; deps?: MemberLimitRemovalDeps } = {},
): Promise<void> {
  const deps = options.deps ?? defaultRemovalDeps;
  const reason = options.reason ?? 'plan seat limit';
  const members = await deps.getMembers(team.id);
  const limit = getTeamSeatLimit(team, members.length);
  if (members.length <= limit) return;

  const removable = members
    .filter((member) => member.uuid !== team.managerUuid)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  for (const member of removable.slice(0, Math.max(0, members.length - limit))) {
    await deps.removeMembership(member.uuid, team.id);
    try {
      await deps.logAudit({
        teamId: team.id,
        actorUuid: team.managerUuid,
        actorUsername: 'system',
        action: 'team.member_removed_plan_limit',
        targetUuid: member.uuid,
        targetUsername: member.username,
        details: { reason, policy: DOWNGRADE_REMOVAL_POLICY, tier: team.tier },
      });
      await deps.notify({
        userUuid: member.uuid,
        type: 'team',
        title: 'Removed from team after plan downgrade',
        message: `${team.name ?? 'Your team'} now has fewer seats. ${DOWNGRADE_REMOVAL_POLICY}.`,
        link: '/dashboard/team',
      });
      if (member.email) {
        const content = buildNotificationEmail({
          subject: `Removed from ${team.name ?? 'your team'} on Ayphr`,
          heading: 'Removed from team',
          intro: `${team.name ?? 'Your team'} changed to the ${PLAN_NAMES[team.tier] ?? team.tier} plan, which includes fewer seats. As a result, your membership was removed.`,
          lines: [
            `Reason: ${reason}.`,
            `Policy: ${DOWNGRADE_REMOVAL_POLICY}.`,
            'You can contact your team manager if you need access restored.',
          ],
        });
        const dispatch = deps.sendEmail ?? sendEmail;
        await dispatch({
          to: member.email,
          subject: content.subject,
          html: content.html,
          text: content.text,
        });
      }
    } catch (error) {
      // The seat must still be freed even if auditing or notification fails.
      log.warn({ error, teamId: team.id, userUuid: member.uuid }, 'failed to record plan-limit removal side effects');
    }
  }
}

export async function sendTrialEndingEmails(now: Date = new Date()): Promise<number> {
  const teams = await getCollection('teams');
  const windowEnd = new Date(now.getTime() + TRIAL_ENDING_WINDOW_MS);
  trackMongoOperation('find', TEAMS_COLLECTION);
  const candidates = await teams
    .find({
      subscriptionStatus: 'trialing',
      trialEnd: { $gt: now, $lte: windowEnd },
    })
    .toArray() as Team[];

  let sentCount = 0;
  for (const team of candidates) {
    if (!team.trialEnd) continue;
    const trialEndDate = new Date(team.trialEnd);
    const alreadySentFor = team.trialEndingEmailFor ? new Date(team.trialEndingEmailFor).getTime() : null;
    if (alreadySentFor === trialEndDate.getTime()) continue;

    // Atomically claim sending for this trialEnd so concurrent runs never double-email.
    trackMongoOperation('findOneAndUpdate', TEAMS_COLLECTION);
    const claimed = await teams.findOneAndUpdate(
      {
        id: team.id,
        trialEnd: trialEndDate,
        trialEndingEmailFor: { $ne: trialEndDate },
      },
      { $set: { trialEndingEmailFor: trialEndDate, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!claimed) continue;

    const planName = PLAN_NAMES[team.tier] ?? team.tier;
    const endsText = trialEndDate.toUTCString();
    await sendManagerBillingEmail(team, {
      subject: `Your Ayphr ${planName} trial ends tomorrow`,
      heading: 'Your trial ends tomorrow',
      intro: `Your free trial for the Ayphr ${planName} plan ends tomorrow. To continue without interruption, no action is needed — your subscription will begin automatically.`,
      details: [
        { label: 'Plan', value: planName },
        { label: 'Trial ends', value: endsText },
      ],
      ctaLabel: 'Manage billing',
      ctaUrl: billingSettingsUrl(),
    });
    sentCount += 1;
  }

  return sentCount;
}
