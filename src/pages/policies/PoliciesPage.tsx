import { Skeleton } from '../../components/common/Skeleton';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { IconArrowRight } from '@tabler/icons-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query/keys';
import logo from '../../assets/logo.svg';
import './Policies.css';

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
  const { data: catalog, isPending: loading } = useQuery({
    queryKey: queryKeys.policies(),
    queryFn: () => api.policies.getAll(),
  });

  return (
    <div className="policies-page">
      <div className="policies-index">
        <header className="policies-index__header">
          <Link to="/" className="policies-brand">
            <img src={logo} alt="Ayphr" width={22} height={22} className="policies-brand__logo" />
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
                  {loading ? <Skeleton width={72} height={12} /> : catalog?.policies[key].updatedDate ?? '—'}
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
