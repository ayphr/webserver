import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconArrowRight, IconFileText, IconScale, IconShield } from '@tabler/icons-react';
import { POLICIES_VERSIONS_URL } from '@common';
import './Policies.css';

interface PoliciesVersions {
  generated_at: string;
  policies: {
    privacy: { version: number; updated_date_formatted: string };
    refund: { version: number; updated_date_formatted: string };
    tos: { version: number; updated_date_formatted: string };
  };
}

const POLICY_ITEMS = [
  {
    key: 'tos' as const,
    to: '/policies/terms',
    title: 'Terms of Service',
    description: 'Rules, responsibilities, and acceptable use for Ayphr.',
    Icon: IconScale,
  },
  {
    key: 'privacy' as const,
    to: '/policies/privacy',
    title: 'Privacy Policy',
    description: 'How we collect, use, store, and protect your data.',
    Icon: IconShield,
  },
  {
    key: 'refund' as const,
    to: '/policies/refunds',
    title: 'Refund & Shipping Policy',
    description: 'Refund eligibility, timelines, and shipping terms.',
    Icon: IconFileText,
  },
];

export const PoliciesPage = () => {
  const [versions, setVersions] = useState<PoliciesVersions | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch(POLICIES_VERSIONS_URL);
        const data = await res.json();
        setVersions(data);
      } catch (err) {
        console.error('Failed to load policies versions:', err);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  return (
    <div className="policies-page">
      <div className="policies-index">
        <header className="policies-index__header">
          <div className="policy-viewer__eyebrow">Legal</div>
          <h1 className="policies-index__title">Policies</h1>
          <p className="policies-index__lead">
            Clear terms for how Ayphr works, how data is handled, and what to expect.
          </p>
        </header>

        <div className="policies-index__list" aria-busy={loading}>
          {POLICY_ITEMS.map(({ key, to, title, description, Icon }) => (
            <Link key={key} to={to} className="policies-index__item">
              <div className="policies-index__icon" aria-hidden="true">
                <Icon size={20} strokeWidth={1.75} />
              </div>
              <div className="policies-index__body">
                <div className="policies-index__item-title-row">
                  <h2 className="policies-index__item-title">{title}</h2>
                  <IconArrowRight className="policies-index__arrow" aria-hidden="true" size={18} strokeWidth={2} />
                </div>
                <p className="policies-index__item-desc">{description}</p>
                <p className="policies-index__item-meta">
                  {loading ? 'Loading date…' : `Last updated ${versions?.policies[key].updated_date_formatted ?? '—'}`}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
};
