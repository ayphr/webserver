import { Skeleton } from '../../components/common/Skeleton';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconArrowRight } from '@tabler/icons-react';
import { POLICIES_VERSIONS_URL } from '@common';
import logo from '../../assets/logo.svg';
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
    description: 'Rules, responsibilities, and acceptable use for Ayphr',
  },
  {
    key: 'privacy' as const,
    to: '/policies/privacy',
    title: 'Privacy Policy',
    description: 'How we collect, use, store, and protect your data',
  },
  {
    key: 'refund' as const,
    to: '/policies/refunds',
    title: 'Refund & Shipping Policy',
    description: 'Refund eligibility, timelines, and shipping terms',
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
          <Link to="/" className="policies-brand">
            <img src={logo} alt="Ayphr" className="policies-brand__logo" />
            <span>Ayphr</span>
          </Link>
          <h1 className="policies-index__title">Policies</h1>
          <p className="policies-index__lead">
            Clear terms for how Ayphr works, how data is handled, and what to expect.
          </p>
        </header>

        <nav className="policies-index__list" aria-label="Policies" aria-busy={loading}>
          {POLICY_ITEMS.map(({ key, to, title, description }) => (
            <Link key={key} to={to} className="policies-index__item">
              <div className="policies-index__body">
                <h2 className="policies-index__item-title">{title}</h2>
                <p className="policies-index__item-desc">{description}</p>
              </div>
              <div className="policies-index__meta-col">
                <span className="policies-index__item-meta">
                  {loading ? <Skeleton width={72} height={12} /> : versions?.policies[key].updated_date_formatted ?? '—'}
                </span>
                <IconArrowRight className="policies-index__arrow" aria-hidden="true" size={16} strokeWidth={1.5} />
              </div>
            </Link>
          ))}
        </nav>

        <footer className="policies-footer">
          <Link to="/policies/terms">Terms</Link>
          <span aria-hidden="true">·</span>
          <Link to="/policies/privacy">Privacy</Link>
          <span aria-hidden="true">·</span>
          <span>&copy; {new Date().getFullYear()} Ayphr</span>
        </footer>
      </div>
    </div>
  );
};
