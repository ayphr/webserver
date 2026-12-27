import { useId, useState } from 'react';
import { IconArrowRight, IconCheck, IconMinus } from '@tabler/icons-react';
import {
  PLAN_FEATURES,
  PLAN_NAMES,
  type PlanFeatures,
  type PlanTier,
} from '@common';
import { Button } from '../../components/common';
import type { ViewportTier } from './useViewportTier';
import './PricingSection.css';

type PricingView = 'simple' | 'detailed';

const PLAN_TIERS: readonly PlanTier[] = ['free', 'plus', 'pro', 'business'];

const PLAN_TAGLINES: Record<PlanTier, string> = {
  free: 'Try Ayphr with a couple of sensors.',
  plus: 'Longer history and automated alerts.',
  pro: 'Teams, forecasts, and bigger fleets.',
  business: 'Full scale, privacy, and Iris Ultra.',
};

const PLAN_BADGE: Partial<Record<PlanTier, string>> = {
  pro: 'Popular',
};

const PLAN_PRICES_AUD: Record<PlanTier, { monthly: string | null; yearly: string | null }> = {
  free: { monthly: null, yearly: null },
  plus: { monthly: '$7.00', yearly: '$70.00' },
  pro: { monthly: '$29.00', yearly: '$290.00' },
  business: { monthly: '$69.00', yearly: '$690.00' },
};

const formatCompactNumber = (value: number): string => {
  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}m`;
  }
  if (value >= 1_000) {
    const thousands = value / 1_000;
    return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(1)}k`;
  }
  return value.toString();
};

const formatRetention = (days: number): string => {
  if (days >= 365) {
    const years = days / 365;
    return `${Number.isInteger(years) ? years : years.toFixed(1)}y`;
  }
  return `${days}d`;
};

const formatVariants = (features: PlanFeatures): string =>
  features.availableAssistantVariants
    .map((v) => v.charAt(0).toUpperCase() + v.slice(1))
    .join(', ');

const formatSeats = (features: PlanFeatures): string =>
  features.maxUsers === 1 ? '1 user' : `Up to ${features.maxUsers} users`;

const getSimpleHighlights = (features: PlanFeatures): string[] => [
  `${formatCompactNumber(features.sharedMaxDataPointsPerUser)} data points / user`,
  `${formatRetention(features.dataRetentionDays)} retention`,
  `${features.maxDevices} devices · ${features.maxLocations} location${features.maxLocations === 1 ? '' : 's'}`,
  `Iris ${formatVariants(features)}`,
  features.alertsAndWebhooks ? 'Automations & alerts' : 'Basic dashboard access',
  features.forecasts ? 'Forecasting included' : formatSeats(features),
];

const VARIANT_DETAIL: Record<PlanTier, string> = {
  free: 'Lite',
  plus: 'Lite',
  pro: 'Lite, Standard',
  business: 'Lite, Standard, Ultra',
};

const BooleanCell = ({ value }: { value: boolean }) =>
  value ? (
    <span className="lp-pricing__bool lp-pricing__bool--yes" aria-label="Included">
      <IconCheck size={17} stroke={2.1} aria-hidden="true" />
    </span>
  ) : (
    <span className="lp-pricing__bool lp-pricing__bool--no" aria-label="Not included">
      <IconMinus size={15} stroke={1.75} aria-hidden="true" />
    </span>
  );

type ComparisonRow = {
  key: string;
  title: string;
  description?: React.ReactNode;
  render: (planTier: PlanTier, features: PlanFeatures) => React.ReactNode;
  rowClassName?: string;
};

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    key: 'max-data-points',
    title: 'Max data points',
    description: 'One data point is a time-stamped snapshot of temperature, humidity, and pressure.',
    render: (_t, f) => formatCompactNumber(f.sharedMaxDataPointsPerUser),
  },
  {
    key: 'retention',
    title: 'Data retention',
    description: 'How long data points are kept for',
    render: (_t, f) => formatRetention(f.dataRetentionDays),
  },
  {
    key: 'max-devices',
    title: 'Max devices',
    description: 'Each device stores independent data',
    render: (_t, f) => f.maxDevices,
  },
  {
    key: 'max-locations',
    title: 'Max locations',
    description: 'Organise devices into locations for richer analysis',
    render: (_t, f) => f.maxLocations,
  },
  {
    key: 'pooled-credits',
    title: 'Pooled credits/month',
    description: 'Credits are for Queries and the Iris assistant',
    render: (_t, f) => formatCompactNumber(f.sharedMonthlyCreditsPerUser),
  },
  {
    key: 'additional-credits',
    title: 'Max additional Credits',
    description: 'One credit = $0.02',
    render: (_t, f) => formatCompactNumber(f.sharedMaxAdditionalCredits),
  },
  {
    key: 'query-cost',
    title: 'Query Cost in Credits',
    description: (
      <>
        <span>Used only for Boost queries</span>
        <span className="lp-pricing__feature-note">cu = Compute Units</span>
      </>
    ),
    render: (_t, f) => (
      <div className="lp-pricing__cell-stack">
        <span className="lp-pricing__cell-line">
          <em>Standard:</em> {f.queryCostCredits === 0 ? 'Free' : `${f.queryCostCredits}/cu`}
        </span>
        <span className="lp-pricing__cell-line">
          <em>Boost:</em> {f.boostedQueryCostCredits}/cu
        </span>
      </div>
    ),
  },
  {
    key: 'assistant-variants',
    title: 'Assistant variants',
    description: (
      <>
        <span>Models used by the Iris assistant</span>
        <span className="lp-pricing__feature-note">
          <em>Lite:</em> Gemini 3.5 Flash-Lite (minimal)
        </span>
        <span className="lp-pricing__feature-note">
          <em>Standard:</em> Gemini Helium (low)
        </span>
        <span className="lp-pricing__feature-note">
          <em>Ultra:</em> Gemini 4 Neon (medium)
        </span>
      </>
    ),
    render: (planTier) => (
      <span className="lp-pricing__cell-primary">{VARIANT_DETAIL[planTier]}</span>
    ),
  },
  {
    key: 'automations',
    title: 'Automations',
    description: 'Create alerts and Iris workflows, and manage external integrations',
    render: (_t, f) => <BooleanCell value={f.alertsAndWebhooks} />,
  },
  {
    key: 'sms-alerting',
    title: 'SMS Alerting',
    description: 'Get high-priority alerts via SMS',
    render: (_t, f) =>
      f.smsAlertingPerMonth > 0 ? (
        `${f.smsAlertingPerMonth}/month`
      ) : (
        <span className="lp-pricing__bool lp-pricing__bool--no" aria-label="Not included">
          <IconMinus size={15} stroke={1.75} aria-hidden="true" />
        </span>
      ),
  },
  {
    key: 'automated-reports',
    title: 'Automated Reports',
    description: 'Set up automated reporting',
    render: (_t, f) => <BooleanCell value={f.automatedReports} />,
  },
  {
    key: 'forecasts',
    title: 'Forecasts',
    description: 'Use powerful modelling capabilities to understand trends within your data',
    render: (_t, f) => <BooleanCell value={f.forecasts} />,
  },
  {
    key: 'max-users',
    title: 'Max users',
    render: (_t, f) =>
      f.extraUserAddonPriceAud !== undefined ? (
        <div className="lp-pricing__cell-stack">
          <span className="lp-pricing__cell-primary">{f.maxUsers}</span>
          <span className="lp-pricing__cell-sub">(+${f.extraUserAddonPriceAud}/user extra)</span>
        </div>
      ) : (
        f.maxUsers
      ),
  },
  {
    key: 'price-monthly',
    title: 'Price (monthly) in AUD',
    rowClassName: 'lp-pricing__price-tr',
    render: (planTier) =>
      PLAN_PRICES_AUD[planTier].monthly ?? (
        <span className="lp-pricing__bool lp-pricing__bool--no" aria-label="Free">
          <IconMinus size={15} stroke={1.75} aria-hidden="true" />
        </span>
      ),
  },
  {
    key: 'price-yearly',
    title: 'Price (yearly) in AUD',
    rowClassName: 'lp-pricing__price-tr',
    render: (planTier) =>
      PLAN_PRICES_AUD[planTier].yearly ?? (
        <span className="lp-pricing__bool lp-pricing__bool--no" aria-label="Free">
          <IconMinus size={15} stroke={1.75} aria-hidden="true" />
        </span>
      ),
  },
];

export const PricingSection = ({ tier = 'desktop' }: { tier?: ViewportTier }) => {
  const [view, setView] = useState<PricingView>('simple');
  const baseId = useId();
  const isSimple = view === 'simple';

  const handleToggleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      setView((current) => (current === 'simple' ? 'detailed' : 'simple'));
    }
  };

  return (
    <section
      className={`lp-section lp-pricing lp-pricing--${tier}`}
      id="pricing"
      aria-labelledby={`${baseId}-title`}
    >
      <header className="lp-section__head lp-pricing__head">
        <div className="lp-pricing__title-row">
          <h2 id={`${baseId}-title`} className="lp-section__title">
            Plans for every fleet
          </h2>

          <div
            className={`lp-pricing__toggle ${isSimple ? 'is-simple' : 'is-detailed'}`}
            role="tablist"
            aria-label="Pricing view"
            onKeyDown={handleToggleKeyDown}
          >
            <span className="lp-pricing__toggle-thumb" aria-hidden="true" />
            <button
              type="button"
              role="tab"
              id={`${baseId}-tab-simple`}
              aria-selected={isSimple}
              aria-controls={`${baseId}-panel-simple`}
              tabIndex={isSimple ? 0 : -1}
              className={`lp-pricing__toggle-btn ${isSimple ? 'is-active' : ''}`}
              onClick={() => setView('simple')}
            >
              Simple
            </button>
            <button
              type="button"
              role="tab"
              id={`${baseId}-tab-detailed`}
              aria-selected={!isSimple}
              aria-controls={`${baseId}-panel-detailed`}
              tabIndex={!isSimple ? 0 : -1}
              className={`lp-pricing__toggle-btn ${!isSimple ? 'is-active' : ''}`}
              onClick={() => setView('detailed')}
            >
              Detailed
            </button>
          </div>
        </div>

        <p className="lp-section__lede lp-pricing__lede">
          Start free and upgrade when you need longer retention, alerts, or team access.
        </p>
      </header>

      <div className="lp-pricing__stage">
        <div
          id={`${baseId}-panel-simple`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-simple`}
          aria-hidden={!isSimple}
          className={`lp-pricing__panel ${isSimple ? 'is-active' : ''}`}
        >
          <div className="lp-pricing__panel-inner">
            <div className="lp-pricing__grid">
              {PLAN_TIERS.map((planTier) => {
                const features = PLAN_FEATURES[planTier];
                const badge = PLAN_BADGE[planTier];
                const prices = PLAN_PRICES_AUD[planTier];
                const isFree = planTier === 'free';
                return (
                  <article
                    key={planTier}
                    className={`lp-pricing-card ${planTier === 'pro' ? 'is-featured' : ''}`}
                  >
                    <div className="lp-pricing-card__head">
                      <div className="lp-pricing-card__title-row">
                        <h3 className="lp-pricing-card__name">{PLAN_NAMES[planTier]}</h3>
                        {badge && <span className="lp-pricing-card__badge">{badge}</span>}
                      </div>
                      <p className="lp-pricing-card__tagline">{PLAN_TAGLINES[planTier]}</p>
                    </div>

                    <div className="lp-pricing-card__price-row">
                      <div className="lp-pricing-card__price-main">
                        <span className="lp-pricing-card__price">
                          {isFree ? '$0' : prices.monthly}
                        </span>
                        {!isFree && <span className="lp-pricing-card__price-unit">/mo</span>}
                      </div>
                      <span className="lp-pricing-card__price-note">
                        {isFree
                          ? 'Free forever'
                          : features.extraUserAddonPriceAud !== undefined
                            ? `${prices.yearly}/yr · +$${features.extraUserAddonPriceAud}/user extra`
                            : `AUD · or ${prices.yearly}/yr`}
                      </span>
                    </div>

                    <ul className="lp-pricing-card__features">
                      {getSimpleHighlights(features).map((line) => (
                        <li key={line}>
                          <IconCheck size={14} stroke={2} aria-hidden="true" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="lp-pricing-card__action">
                      <Button
                        to="/auth/register"
                        variant={planTier === 'pro' ? 'primary' : 'secondary'}
                        className={`lp-btn ${planTier === 'pro' ? 'lp-btn--primary' : 'lp-btn--secondary'}`}
                      >
                        <span>{isFree ? 'Start for free' : `Choose ${PLAN_NAMES[planTier]}`}</span>
                        <IconArrowRight size={15} stroke={1.75} aria-hidden="true" />
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>

        <div
          id={`${baseId}-panel-detailed`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-detailed`}
          aria-hidden={isSimple}
          className={`lp-pricing__panel ${!isSimple ? 'is-active' : ''}`}
        >
          <div className="lp-pricing__panel-inner">
            <div className="lp-pricing__table-wrap">
              <table className="lp-pricing__table">
                <thead>
                  <tr>
                    <th scope="col" className="lp-pricing__col-feature">
                      <span className="sr-only">Feature</span>
                    </th>
                    {PLAN_TIERS.map((planTier) => (
                      <th
                        key={planTier}
                        scope="col"
                        className={`lp-pricing__col-plan ${planTier === 'pro' ? 'is-featured' : ''}`}
                      >
                        <div className="lp-pricing__th-inner">
                          <span>{PLAN_NAMES[planTier]}</span>
                          {PLAN_BADGE[planTier] && (
                            <span className="lp-pricing-card__badge">{PLAN_BADGE[planTier]}</span>
                          )}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.key} className={row.rowClassName}>
                      <th scope="row" className="lp-pricing__col-feature">
                        <div className="lp-pricing__feature-cell">
                          <span className="lp-pricing__feature-title">{row.title}</span>
                          {row.description && (
                            <span className="lp-pricing__feature-desc">{row.description}</span>
                          )}
                        </div>
                      </th>
                      {PLAN_TIERS.map((planTier) => (
                        <td
                          key={planTier}
                          className={`lp-pricing__col-plan ${planTier === 'pro' ? 'is-featured' : ''}`}
                        >
                          {row.render(planTier, PLAN_FEATURES[planTier])}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr className="lp-pricing__cta-row">
                    <th scope="row" className="lp-pricing__col-feature">
                      <span className="lp-pricing__feature-title">Get started</span>
                    </th>
                    {PLAN_TIERS.map((planTier) => (
                      <td
                        key={planTier}
                        className={`lp-pricing__col-plan ${planTier === 'pro' ? 'is-featured' : ''}`}
                      >
                        <Button
                          to="/auth/register"
                          variant={planTier === 'pro' ? 'primary' : 'secondary'}
                          className={`lp-btn lp-btn--compact ${
                            planTier === 'pro' ? 'lp-btn--primary' : 'lp-btn--secondary'
                          }`}
                        >
                          {planTier === 'free' ? 'Start free' : `Get ${PLAN_NAMES[planTier]}`}
                        </Button>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
