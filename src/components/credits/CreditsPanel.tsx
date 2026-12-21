import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  IconAlertCircle,
  IconCalendar,
  IconCheck,
  IconCoin,
  IconCopy,
  IconLock,
  IconPlus,
} from '@tabler/icons-react';
import {
  ADDITIONAL_CREDIT_MIN_PURCHASE,
  ADDITIONAL_CREDIT_PRICE_CENTS,
  CREDIT_TRANSACTION_RECENT_DAYS,
  CREDIT_TRANSACTION_RETENTION_DAYS,
  PLAN_NAMES,
  type CreditBalance,
  type CreditTransaction,
  type CreditTransactionWindow,
} from '@common';
import {
  Avatar,
  Button,
  DateTimeChip,
  Input,
  Pagination,
  Select,
  Tooltip,
  createTabKeyDownHandler,
} from '../common';
import { Skeleton, SkeletonCards, SkeletonRows } from '../common/Skeleton';
import '../common/Tabs.css';
import { formatCredits } from '../../lib/credits';
import { getActiveUserUuid } from '../../lib/accounts';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query/keys';
import { useCreditsMe, useCreditTransactions } from '../../lib/query/hooks/useCredits';
import { useTeamMe } from '../../lib/query/hooks/useTeams';
import './CreditsPanel.css';

type CreditsTab = 'overview' | 'buy' | 'history';
type KindFilter = 'all' | CreditTransaction['kind'];

type Props = {
  initialCredits?: CreditBalance | null;
  onCreditsChange?: (credits: CreditBalance) => void;
  userUuid?: string;
};

const TABS: Array<{ id: CreditsTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'buy', label: 'Buy' },
  { id: 'history', label: 'History' },
];

const PRESET_AMOUNTS = [50, 100, 250, 500, 1000];
const HISTORY_PAGE_SIZE = 8;

const KIND_LABELS: Record<CreditTransaction['kind'], string> = {
  grant: 'Added',
  charge: 'Used',
  hold: 'Held',
  release: 'Released',
};

const REASON_LABELS: Record<string, string> = {
  stripe_additional_credits_purchase: 'Purchased additional credits',
  staff_grant: 'Staff credit grant',
  additional_credits_granted: 'Additional credits granted',
  assistant_stream_release: 'Assistant hold released',
  assistant_stream_charge: 'Assistant usage',
};

function capitalizeFirst(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function formatTransactionReason(tx: CreditTransaction): string {
  if (tx.reason && REASON_LABELS[tx.reason]) return REASON_LABELS[tx.reason];
  if (tx.reason) return capitalizeFirst(tx.reason.replace(/_/g, ' '));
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

const CopyReferenceButton = ({ value, hasReference }: { value: string; hasReference: boolean }) => {
  const [copied, setCopied] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard access can be unavailable; leave the button in its default state.
    }
  };

  const tooltipLabel = copied
    ? 'Copied'
    : hasReference
      ? 'Copy reference'
      : 'Copy transaction ID';

  return (
    <Tooltip content={tooltipLabel}>
      <button
        type="button"
        className={`credits__tx-copy${copied ? ' credits__tx-copy--copied' : ''}`}
        onClick={() => { void handleCopy(); }}
        aria-label={tooltipLabel}
      >
        <span className="credits__tx-copy-icons" aria-hidden="true">
          <IconCopy size={15} strokeWidth={1.75} className="credits__tx-copy-icon" />
          <IconCheck size={15} strokeWidth={2} className="credits__tx-copied-icon" />
        </span>
      </button>
    </Tooltip>
  );
};

export const CreditsPanel = ({ initialCredits = null, onCreditsChange, userUuid }: Props) => {
  const tabsId = useId();
  const queryClient = useQueryClient();
  const creditsQuery = useCreditsMe(initialCredits);
  const teamQuery = useTeamMe();

  const [activeTab, setActiveTab] = useState<CreditsTab>('overview');
  const [purchaseAmount, setPurchaseAmount] = useState<string>('100');
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [checkoutBanner, setCheckoutBanner] = useState<'success' | 'cancel' | null>(() => {
    if (typeof window === 'undefined') return null;
    const status = new URLSearchParams(window.location.search).get('checkout');
    return status === 'success' || status === 'cancel' ? status : null;
  });

  const [historyWindow, setHistoryWindow] = useState<CreditTransactionWindow>('recent');
  const [historyKind, setHistoryKind] = useState<KindFilter>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [historyPage, setHistoryPage] = useState(1);

  const historyQueryParams = useMemo(
    () => ({
      window: historyWindow,
      kind: historyKind,
      q: historySearch.trim() || undefined,
      page: historyPage,
      limit: HISTORY_PAGE_SIZE,
    }),
    [historyWindow, historyKind, historySearch, historyPage],
  );

  const transactionsQuery = useCreditTransactions(historyQueryParams, activeTab === 'history');

  const credits = creditsQuery.data ?? initialCredits;
  const isLoading = !credits && creditsQuery.isPending;
  const error = creditsQuery.error instanceof Error
    ? creditsQuery.error.message
    : creditsQuery.error
      ? 'Failed to load your credits'
      : null;

  useEffect(() => {
    if (creditsQuery.data) onCreditsChange?.(creditsQuery.data);
  }, [creditsQuery.data, onCreditsChange]);

  useEffect(() => {
    if (checkoutBanner !== 'success') return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.creditsMe() });
    void queryClient.invalidateQueries({ queryKey: ['credits', 'transactions'] });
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

  const memberByUuid = useMemo(() => {
    const map = new Map<string, { uuid: string; username: string }>();
    for (const member of teamQuery.data?.members ?? []) {
      map.set(member.uuid, { uuid: member.uuid, username: member.username });
    }
    return map;
  }, [teamQuery.data?.members]);

  const currentUserUuid = userUuid ?? getActiveUserUuid();
  const isTeamManager = Boolean(
    currentUserUuid
    && teamQuery.data
    && (
      teamQuery.data.team.managerUuid === currentUserUuid
      || teamQuery.data.members.some((m) => m.uuid === currentUserUuid && m.role === 'manager')
    ),
  );

  const handleTabsKeyDown = createTabKeyDownHandler<CreditsTab>(setActiveTab);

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
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-busy="true" aria-label="Loading credits">
        <SkeletonCards count={3} height={96} />
        <Skeleton height={220} radius={14} />
      </div>
    );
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
  const additionalPercent = credits.additionalLimit > 0
    ? Math.min(100, (credits.additional / credits.additionalLimit) * 100)
    : 0;

  const canBuy = isTeamManager
    && credits.additionalCapacity >= ADDITIONAL_CREDIT_MIN_PURCHASE
    && parsedAmount >= ADDITIONAL_CREDIT_MIN_PURCHASE
    && parsedAmount <= credits.additionalCapacity
    && !isCheckingOut;

  const historyData = transactionsQuery.data;
  const transactions = historyData?.transactions ?? [];
  const totalPages = historyData?.totalPages ?? 1;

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

      <div
        className="ui-tabs"
        role="tablist"
        aria-label="Credits sections"
        onKeyDown={handleTabsKeyDown}
      >
        {TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`${tabsId}-tab-${tab.id}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`${tabsId}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className={`ui-tab${selected ? ' ui-tab--active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && (
        <div
          id={`${tabsId}-panel-overview`}
          role="tabpanel"
          aria-labelledby={`${tabsId}-tab-overview`}
          className="ui-tab-panel credits__panel"
        >
          <div className="credits__hero">
            <div className="credits__hero-icon">
              <IconCoin aria-hidden="true" size={28} strokeWidth={1.5} />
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
              <div className="credits__stat-action">
                <Button
                  variant="secondary"
                  onClick={() => setActiveTab('buy')}
                >
                  Buy additional
                </Button>
              </div>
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

          <p className="credits__note">
            Monthly credits reset on <DateTimeChip date={credits.monthlyResetsAt} variant="inline" />. Additional credits carry over every month and do not reset.
          </p>
        </div>
      )}

      {activeTab === 'buy' && (
        <div
          id={`${tabsId}-panel-buy`}
          role="tabpanel"
          aria-labelledby={`${tabsId}-tab-buy`}
          className="ui-tab-panel credits__panel"
        >
          <section className="credits__surface">
            <div className="credits__surface-header">
              <div>
                <h3 className="credits__surface-title">Buy additional credits</h3>
                <p className="credits__surface-subtitle">
                  A$0.02 per credit · Carries over every month on your {PLAN_NAMES[credits.plan]} plan.
                </p>
              </div>
              <span className="credits__capacity-pill">
                {formatCredits(credits.additionalCapacity)} available of {formatCredits(credits.additionalLimit)}
              </span>
            </div>

            <div className="credits__capacity">
              <div
                className="credits__bar"
                role="progressbar"
                aria-label="Additional credits capacity"
                aria-valuemin={0}
                aria-valuemax={credits.additionalLimit}
                aria-valuenow={credits.additional}
              >
                <span className="credits__bar-fill" style={{ width: `${additionalPercent}%` }} />
              </div>
              <div className="credits__capacity-meta">
                <span>{formatCredits(credits.additional)} owned</span>
                <span>{formatCredits(credits.additionalCapacity)} capacity left</span>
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
                      className={`credits__preset${parsedAmount === preset ? ' is-active' : ''}`}
                      onClick={() => {
                        setPurchaseError(null);
                        setPurchaseAmount(String(preset));
                      }}
                    >
                      <span className="credits__preset-credits">{formatCredits(preset)}</span>
                      <span className="credits__preset-price">{formatAud(preset)}</span>
                    </button>
                  ))}
                </div>

                <div className="credits__buy-controls">
                  <div className="credits__buy-input">
                    <Input
                      type="number"
                      label={`Custom amount (min ${ADDITIONAL_CREDIT_MIN_PURCHASE})`}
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

                  <div className="credits__checkout-bar">
                    <div className="credits__checkout-total">
                      <span className="credits__checkout-label">Total due</span>
                      <span className="credits__checkout-amount">
                        {parsedAmount >= ADDITIONAL_CREDIT_MIN_PURCHASE ? formatAud(parsedAmount) : 'A$0.00'}
                      </span>
                    </div>
                    <Button
                      variant="primary"
                      onClick={() => void handleCheckout()}
                      isLoading={isCheckingOut}
                      disabled={!canBuy}
                    >
                      Continue to Stripe
                    </Button>
                  </div>
                </div>

                {purchaseError && (
                  <p className="credits__inline-error" role="alert">{purchaseError}</p>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'history' && (
        <div
          id={`${tabsId}-panel-history`}
          role="tabpanel"
          aria-labelledby={`${tabsId}-tab-history`}
          className="ui-tab-panel credits__panel"
        >
          <section className="credits__surface">
            <div className="credits__history-top">
              <div className="credits__segmented" role="group" aria-label="Transaction time window">
                <button
                  type="button"
                  className={`credits__segmented-btn${historyWindow === 'recent' ? ' is-active' : ''}`}
                  onClick={() => {
                    setHistoryWindow('recent');
                    setHistoryPage(1);
                  }}
                >
                  Recent ({CREDIT_TRANSACTION_RECENT_DAYS}d)
                </button>
                <button
                  type="button"
                  className={`credits__segmented-btn${historyWindow === 'archive' ? ' is-active' : ''}`}
                  onClick={() => {
                    setHistoryWindow('archive');
                    setHistoryPage(1);
                  }}
                >
                  Archive (31–{CREDIT_TRANSACTION_RETENTION_DAYS}d)
                </button>
              </div>
            </div>

            <div className="credits__history-filters">
              <div className="credits__history-search">
                <Input
                  type="search"
                  placeholder="Search reason, reference, or ID…"
                  aria-label="Search credit transactions"
                  value={historySearch}
                  onChange={(e) => {
                    setHistorySearch(e.target.value);
                    setHistoryPage(1);
                  }}
                />
              </div>
              <div className="credits__history-kind">
                <Select
                  aria-label="Filter by transaction type"
                  value={historyKind}
                  onChange={(e) => {
                    setHistoryKind(e.target.value as KindFilter);
                    setHistoryPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All types' },
                    { value: 'grant', label: 'Added' },
                    { value: 'charge', label: 'Used' },
                    { value: 'hold', label: 'Held' },
                    { value: 'release', label: 'Released' },
                  ]}
                  fullWidth
                />
              </div>
            </div>

            {transactionsQuery.isPending ? (
              <SkeletonRows count={5} height={44} />
            ) : transactionsQuery.error ? (
              <p className="credits__inline-error" role="alert">
                {transactionsQuery.error instanceof Error
                  ? transactionsQuery.error.message
                  : 'Failed to load transaction history.'}
              </p>
            ) : transactions.length === 0 ? (
              <div className="credits__empty">
                <p className="credits__muted">
                  {historySearch.trim() || historyKind !== 'all'
                    ? 'No transactions match your current filters.'
                    : historyWindow === 'recent'
                      ? `No transactions in the last ${CREDIT_TRANSACTION_RECENT_DAYS} days.`
                      : `No archived transactions from days 31–${CREDIT_TRANSACTION_RETENTION_DAYS}.`}
                </p>
              </div>
            ) : (
              <div className="credits__tx-table" role="table" aria-label="Credit transactions">
                <div className="credits__tx-header" role="row">
                  <span role="columnheader">Type</span>
                  <span role="columnheader">Details</span>
                  <span role="columnheader">Member</span>
                  <span role="columnheader">Date</span>
                  <span role="columnheader" className="credits__tx-right">Amount</span>
                  <span role="columnheader" className="sr-only">Copy reference</span>
                </div>
                {transactions.map((tx) => {
                  const member = tx.actorUuid ? memberByUuid.get(tx.actorUuid) : undefined;
                  return (
                    <div key={tx.id} className="credits__tx-row" role="row">
                      <div role="cell">
                        <span className={`credits__tx-badge credits__tx-badge--${tx.kind}`}>
                          {KIND_LABELS[tx.kind]}
                        </span>
                      </div>
                      <div className="credits__tx-main" role="cell">
                        <span className="credits__tx-reason">{formatTransactionReason(tx)}</span>
                      </div>
                      <div className="credits__tx-member" role="cell">
                        {member ? (
                          <>
                            <Avatar username={member.username} size={20} />
                            <span className="credits__tx-member-name">{member.username}</span>
                          </>
                        ) : (
                          <span className="credits__tx-member-fallback">
                            {tx.actorUuid ? 'Former member' : 'System'}
                          </span>
                        )}
                      </div>
                      <div className="credits__tx-date" role="cell">
                        <DateTimeChip date={tx.createdAt} variant="plain" />
                      </div>
                      <div className="credits__tx-meta credits__tx-right" role="cell">
                        <span className={`credits__tx-amount credits__tx-amount--${tx.kind}`}>
                          {formatTransactionDelta(tx)}
                        </span>
                      </div>
                      <div className="credits__tx-actions" role="cell">
                        <CopyReferenceButton
                          value={tx.referenceId ?? tx.id}
                          hasReference={Boolean(tx.referenceId)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <Pagination
              page={historyData?.page ?? historyPage}
              totalPages={totalPages}
              onPageChange={setHistoryPage}
              disabled={transactionsQuery.isFetching}
            />
          </section>
        </div>
      )}
    </div>
  );
};

export default CreditsPanel;
