import { ADDITIONAL_CREDIT_MIN_PURCHASE } from '@common';
import { json, parsePositiveInt, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import { getCreditBalance } from '../../lib/credits';
import { listCreditTransactions } from '../../lib/db/creditLedger';
import { getTeamForUser } from '../../lib/db/teams';
import { canManageTeamRole } from '../../lib/teamAccess';
import { createAdditionalCreditsCheckout } from '../../lib/subscriptions';

const handleCreditsMe = requireAuth(async (_request, user) => {
  return json({ credits: await getCreditBalance(user) });
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true });

const handleCreditsTransactions = requireAuth(async (request, user) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ transactions: [] });
  const limitParam = new URL(request.url).searchParams.get('limit');
  const limit = limitParam ? (parsePositiveInt(limitParam) ?? 50) : 50;
  const transactions = await listCreditTransactions(team.id, limit);
  return json({ transactions });
}, { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true });

const handleCreditsCheckout = requireAuth(async (request, user) => {
  const team = await getTeamForUser(user);
  if (!team) return json({ error: 'No team found' }, 404);
  if (!canManageTeamRole(user, team)) {
    return json({ error: 'Only the team manager can purchase additional credits' }, 403);
  }

  const body = await readJsonBody(request);
  const rawCredits = body?.credits;
  if (typeof rawCredits !== 'number' || !Number.isInteger(rawCredits) || rawCredits < ADDITIONAL_CREDIT_MIN_PURCHASE) {
    return json({ error: `Minimum purchase is ${ADDITIONAL_CREDIT_MIN_PURCHASE} credits` }, 400);
  }

  const balance = await getCreditBalance(user);
  if (balance.additionalCapacity <= 0) {
    return json({ error: 'Additional credit limit reached for your plan' }, 409);
  }
  if (rawCredits > balance.additionalCapacity) {
    return json({ error: `You can buy up to ${balance.additionalCapacity} more additional credits on your current plan` }, 400);
  }

  const result = await createAdditionalCreditsCheckout(team, user, rawCredits);
  if (result.kind === 'unavailable') {
    return json({ error: 'Stripe is not configured' }, 503);
  }
  if (result.kind === 'failed') {
    return json({ error: 'Failed to create checkout session' }, 502);
  }
  return json({ url: result.url });
});

export { handleCreditsMe, handleCreditsTransactions, handleCreditsCheckout };
