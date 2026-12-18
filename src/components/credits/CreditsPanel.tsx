import { Skeleton, SkeletonCards, SkeletonRows } from '../common/Skeleton';
import { Button, Input } from '../common';
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  IconAlertCircle,
  IconCalendar,
  IconCheck,
  IconCoin,
  IconHistory,
  IconLock,
  IconPlus,
} from '@tabler/icons-react';
import {
  ADDITIONAL_CREDIT_MIN_PURCHASE,
  ADDITIONAL_CREDIT_PRICE_CENTS,
  PLAN_NAMES,
  type CreditBalance,
  type CreditTransaction,
} from '@common';
import { formatCreditDateTime, formatCredits } from '../../lib/credits';
import { getActiveUserUuid } from '../../lib/accounts';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query/keys';
import { useCreditsMe, useCreditTransactions } from '../../lib/query/hooks/useCredits';
import { useTeamMe } from '../../lib/query/hooks/useTeams';
import './CreditsPanel.css';

type Props = {
  initialCredits?: CreditBalance | null;
  onCreditsChange?: (credits: CreditBalance) => void;
  userUuid?: string;
};

const PRESET_AMOUNTS = [50, 100, 250, 500, 1000];

const REASON_LABELS: Record<string, string> = {
  stripe_additional_credits_purchase: 'Purchased additional credits',
  staff_grant: 'Staff credit grant',
  additional_credits_granted: 'Additional credits granted',
  assistant_stream_release: 'Assistant hold released',
  assistant_stream_charge: 'Assistant usage',
};

function formatTransactionReason(tx: CreditTransaction): string {
  if (tx.reason && REASON_LABELS[tx.reason]) return REASON_LABELS[tx.reason];
  if (tx.reason) return tx.reason.replace(/_/g, ' ');
  switch (tx.kind) {
    case 'grant':
      return 'Additional credits granted';
    case 'charge':
      return 'Credits used';
    case 'hold':
      return 'Credits reserved';
    case 'release':
      return 'Hold released';
  }
}

function formatTransactionDelta(tx: CreditTransaction): string {
  const formatted = formatCredits(tx.amount);
  if (tx.kind === 'grant' || tx.kind === 'release') return `+${formatted}`;
  if (tx.kind === 'charge' || tx.kind === 'hold') return `-${formatted}`;
  return formatted;
}

function formatAud(creditsAmount: number): string {
  const dollars = (creditsAmount * ADDITIONAL_CREDIT_PRICE_CENTS) / 100;
  return `A$${dollars.toFixed(2)}`;
}

export const CreditsPanel = ({ initialCredits = null, onCreditsChange, userUuid }: Props) => {
  const queryClient = useQueryClient();
  const creditsQuery = useCreditsMe(initialCredits);
  const transactionsQuery = useCreditTransactions(50);
  const teamQuery = useTeamMe();

  const credits = creditsQuery.data ?? initialCredits;
  const isLoading = !credits && creditsQuery.isPending;
  const error = creditsQuery.error instanceof Error ? creditsQuery.error.message : creditsQuery.error ? 'Failed to load your credits' : null;

  const [purchaseAmount, setPurchaseAmount] = useState<string>('100');
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [checkoutBanner, setCheckoutBanner] = useState<'success' | 'cancel' | null>(() => {
    if (typeof window === 'undefined') return null;
    const status = new URLSearchParams(window.location.search).get('checkout');
    return status === 'success' || status === 'cancel' ? status : null;
  });

  useEffect(() => {
    if (creditsQuery.data) onCreditsChange?.(creditsQuery.data);
  }, [creditsQuery.data, onCreditsChange]);

  useEffect(() => {
    if (checkoutBanner !== 'success') return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.creditsMe() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.creditTransactions(50) });
  }, [checkoutBanner, queryClient]);

  useEffect(() => {
    if (!credits) return;
    const current = Number(purchaseAmount);
    if (credits.additionalCapacity > 0 && (!Number.isFinite(current) || current > credits.additionalCapacity)) {
      const next = Math.min(100, credits.additionalCapacity);
      setPurchaseAmount(String(Math.max(ADDITIONAL_CREDIT_MIN_PURCHASE, next)));
    }
  }, [credits, purchaseAmount]);

  const parsedAmount = useMemo(() => {
    const n = Number(purchaseAmount);
    return Number.isInteger(n) ? n : 0;
  }, [purchaseAmount]);

  const currentUserUuid = userUuid ?? getActiveUserUuid();
  const isTeamManager = Boolean(
    currentUserUuid
    && teamQuery.data
    && (
      teamQuery.data.team.managerUuid === currentUserUuid
      || teamQuery.data.members.some((m) => m.uuid === currentUserUuid && m.role === 'manager')
    ),
  );

  const handleCheckout = async () => {
    if (!credits) return;
    setPurchaseError(null);
    if (parsedAmount < ADDITIONAL_CREDIT_MIN_PURCHASE) {
      setPurchaseError(`Minimum purchase is ${ADDITIONAL_CREDIT_MIN_PURCHASE} credits.`);
      return;
    }
    if (parsedAmount > credits.additionalCapacity) {
      setPurchaseError(`You can buy up to ${formatCredits(credits.additionalCapacity)} more additional credits on your current plan.`);
      return;
    }

    setIsCheckingOut(true);
    try {
      const url = await api.credits.checkout(parsedAmount);
      window.location.assign(url);
    } catch (err) {
      setPurchaseError(err instanceof Error ? err.message : 'Failed to start Stripe checkout');
      setIsCheckingOut(false);
    }
  };

  if (isLoading && !credits) {
    return (<div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-busy="true" aria-label="Loading credits"><SkeletonCards count={3} height={96} /><Skeleton height={220} radius={14} /></div>);
  }

  if (!credits) {
    return (
      <div className="credits__error" role="alert">
        <IconAlertCircle aria-hidden="true" size={18} />
        <span>{error ?? 'Could not load your credits.'}</span>
      </div>
    );
  }

  const monthlyPercent = credits.monthlyAllowance > 0
    ? Math.min(100, (credits.monthlyUsed / credits.monthlyAllowance) * 100)
    : 0;
  const transactions = transactionsQuery.data ?? [];
  const canBuy = isTeamManager
    && credits.additionalCapacity >= ADDITIONAL_CREDIT_MIN_PURCHASE
    && parsedAmount >= ADDITIONAL_CREDIT_MIN_PURCHASE
    && parsedAmount <= credits.additionalCapacity
    && !isCheckingOut;

  return (
    <div className="credits">
      {error && (
        <div className="credits__error" role="alert">
          <IconAlertCircle aria-hidden="true" size={18} />
          <span>{error}</span>
        </div>
      )}

      {checkoutBanner === 'success' && (
        <div className="credits__banner credits__banner--success" role="status">
          <IconCheck aria-hidden="true" size={18} />
          <span>Payment received. Your additional credits will appear once Stripe confirms the transaction.</span>
          <button type="button" className="credits__banner-close" onClick={() => setCheckoutBanner(null)} aria-label="Dismiss">×</button>
        </div>
      )}

      {checkoutBanner === 'cancel' && (
        <div className="credits__banner" role="status">
          <IconAlertCircle aria-hidden="true" size={18} />
          <span>Credit purchase was cancelled.</span>
          <button type="button" className="credits__banner-close" onClick={() => setCheckoutBanner(null)} aria-label="Dismiss">×</button>
        </div>
      )}

      <div className="credits__hero">
        <div className="credits__hero-icon">
          <IconCoin aria-hidden="true" size={30} strokeWidth={1.5} />
        </div>
        <div className="credits__hero-info">
          <span className="credits__hero-label">Available credits</span>
          <span className="credits__hero-balance">{formatCredits(credits.available)}</span>
          <span className="credits__hero-meta">
            {PLAN_NAMES[credits.plan]} plan · {formatCredits(credits.total)} total owned
          </span>
        </div>
      </div>

      <div className="credits__grid">
        <section className="credits__stat">
          <div className="credits__stat-head">
            <span className="credits__stat-icon"><IconCalendar aria-hidden="true" size={18} strokeWidth={1.75} /></span>
            <span className="credits__stat-label">This month</span>
          </div>
          <span className="credits__stat-value">{formatCredits(credits.monthlyRemaining)}</span>
          <span className="credits__stat-detail">
            remaining of {formatCredits(credits.monthlyAllowance)}
          </span>
          <div
            className="credits__bar"
            role="progressbar"
            aria-label="Monthly credits used"
            aria-valuemin={0}
            aria-valuemax={credits.monthlyAllowance}
            aria-valuenow={credits.monthlyUsed}
          >
            <span className="credits__bar-fill" style={{ width: `${monthlyPercent}%` }} />
          </div>
        </section>

        <section className="credits__stat">
          <div className="credits__stat-head">
            <span className="credits__stat-icon"><IconPlus aria-hidden="true" size={18} strokeWidth={1.75} /></span>
            <span className="credits__stat-label">Additional credits</span>
          </div>
          <span className="credits__stat-value">{formatCredits(credits.additional)}</span>
          <span className="credits__stat-detail">
            of {formatCredits(credits.additionalLimit)} plan limit
          </span>
        </section>

        <section className="credits__stat">
          <div className="credits__stat-head">
            <span className="credits__stat-icon"><IconLock aria-hidden="true" size={18} strokeWidth={1.75} /></span>
            <span className="credits__stat-label">On hold</span>
          </div>
          <span className="credits__stat-value">{formatCredits(credits.onHold)}</span>
          <span className="credits__stat-detail">still yours, not spendable</span>
        </section>
      </div>

      <section className="credits__section">
        <div className="credits__section-head">
          <div>
            <h3 className="credits__section-title">Buy additional credits</h3>
            <p className="credits__section-subtitle">
              A$0.02 per credit · {formatCredits(credits.additionalCapacity)} remaining capacity on your {PLAN_NAMES[credits.plan]} plan.
            </p>
          </div>
        </div>

        {!isTeamManager ? (
          <p className="credits__muted">Only the team manager can purchase additional credits.</p>
        ) : credits.additionalCapacity < ADDITIONAL_CREDIT_MIN_PURCHASE ? (
          <p className="credits__muted">
            {credits.additionalCapacity <= 0
              ? 'Your team has reached the additional credit limit for this plan.'
              : `Only ${formatCredits(credits.additionalCapacity)} credits of capacity remain (minimum purchase is ${ADDITIONAL_CREDIT_MIN_PURCHASE} credits).`}
          </p>
        ) : (
          <div className="credits__buy">
            <div className="credits__presets" role="group" aria-label="Credit amount presets">
              {PRESET_AMOUNTS.filter((preset) => preset <= credits.additionalCapacity).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`credits__preset ${parsedAmount === preset ? 'is-active' : ''}`}
                  onClick={() => {
                    setPurchaseError(null);
                    setPurchaseAmount(String(preset));
                  }}
                >
                  {formatCredits(preset)} ({formatAud(preset)})
                </button>
              ))}
            </div>

            <div className="credits__buy-row">
              <div className="credits__buy-input">
                <Input
                  type="number"
                  label="Credits"
                  min={ADDITIONAL_CREDIT_MIN_PURCHASE}
                  max={credits.additionalCapacity}
                  step={1}
                  value={purchaseAmount}
                  onChange={(e) => {
                    setPurchaseError(null);
                    setPurchaseAmount(e.target.value);
                  }}
                />
              </div>
              <div className="credits__buy-summary">
                <span className="credits__buy-total">
                  {parsedAmount >= ADDITIONAL_CREDIT_MIN_PURCHASE ? formatAud(parsedAmount) : 'A$0.00'}
                </span>
                <span className="credits__buy-rate">AUD via Stripe</span>
              </div>
              <Button
                variant="primary"
                onClick={() => void handleCheckout()}
                isLoading={isCheckingOut}
                disabled={!canBuy}
              >
                Buy credits
              </Button>
            </div>

            {purchaseError && (
              <p className="credits__inline-error" role="alert">{purchaseError}</p>
            )}
          </div>
        )}
      </section>

      <section className="credits__section">
        <div className="credits__section-head">
          <div className="credits__section-title-row">
            <IconHistory aria-hidden="true" size={18} strokeWidth={1.75} />
            <h3 className="credits__section-title">Transaction history</h3>
          </div>
        </div>

        {transactionsQuery.isPending ? (
          <SkeletonRows count={4} height={40} />
        ) : transactionsQuery.error ? (
          <p className="credits__inline-error" role="alert">
            {transactionsQuery.error instanceof Error ? transactionsQuery.error.message : 'Failed to load transaction history.'}
          </p>
        ) : transactions.length === 0 ? (
          <p className="credits__muted">No credit transactions yet.</p>
        ) : (
          <div className="credits__tx-list">
            {transactions.map((tx) => (
              <div key={tx.id} className="credits__tx-row">
                <div className="credits__tx-main">
                  <span className="credits__tx-reason">{formatTransactionReason(tx)}</span>
                  <span className="credits__tx-date">{formatCreditDateTime(tx.createdAt)}</span>
                </div>
                <div className="credits__tx-meta">
                  <span className={`credits__tx-amount credits__tx-amount--${tx.kind}`}>
                    {formatTransactionDelta(tx)}
                  </span>
                  <span className="credits__tx-balance">
                    Additional: {formatCredits(tx.additional)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="credits__note">
        Monthly credits reset on {formatCreditDateTime(credits.monthlyResetsAt)} local time. Additional credits carry over every month and do not reset.
      </p>
    </div>
  );
};

export default CreditsPanel;
