import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  IconBell,
  IconCreditCard,
  IconDeviceDesktop,
  IconHistory,
  IconMapPin,
  IconSearch,
  IconSparkles,
  IconUserCog,
  IconUserMinus,
  IconUserPlus,
} from '@tabler/icons-react';
import type { TeamAuditLog, TeamAuditLogListPayload } from '@common';
import { api } from '../../lib/api';
import { formatDisplayDate } from '../../lib/date';
import { Input, Pagination } from '../common';
import { SkeletonRows } from '../common/Skeleton';
import './TeamPanel.css';

const PAGE_SIZE = 20;

type AuditCategory = 'all' | 'members' | 'billing' | 'devices' | 'locations' | 'alerts' | 'assistant';

const AUDIT_CATEGORIES: ReadonlyArray<{ id: AuditCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'members', label: 'Members' },
  { id: 'billing', label: 'Billing' },
  { id: 'devices', label: 'Devices' },
  { id: 'locations', label: 'Locations' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'assistant', label: 'Assistant' },
];

function classifyAuditAction(action: string): Exclude<AuditCategory, 'all'> | 'other' {
  const lower = action.toLowerCase();
  if (lower.includes('member') || lower.includes('invite') || lower.includes('role')) return 'members';
  if (lower.includes('subscription') || lower.includes('plan') || lower.includes('billing') || lower.includes('credit') || lower.includes('checkout')) return 'billing';
  if (lower.includes('device') || lower.includes('token') || lower.includes('pairing')) return 'devices';
  if (lower.includes('location')) return 'locations';
  if (lower.includes('alert') || lower.includes('integration') || lower.includes('webhook')) return 'alerts';
  if (lower.includes('assistant') || lower.includes('iris')) return 'assistant';
  return 'other';
}

function getAuditIcon(action: string): ReactNode {
  const lower = action.toLowerCase();
  if (lower.includes('remove') || lower.includes('revoked') || lower.includes('left')) {
    return <IconUserMinus size={16} strokeWidth={1.5} aria-hidden="true" />;
  }
  if (lower.includes('role')) {
    return <IconUserCog size={16} strokeWidth={1.5} aria-hidden="true" />;
  }
  if (lower.includes('member') || lower.includes('invite')) {
    return <IconUserPlus size={16} strokeWidth={1.5} aria-hidden="true" />;
  }
  const category = classifyAuditAction(action);
  switch (category) {
    case 'billing':
      return <IconCreditCard size={16} strokeWidth={1.5} aria-hidden="true" />;
    case 'devices':
      return <IconDeviceDesktop size={16} strokeWidth={1.5} aria-hidden="true" />;
    case 'locations':
      return <IconMapPin size={16} strokeWidth={1.5} aria-hidden="true" />;
    case 'alerts':
      return <IconBell size={16} strokeWidth={1.5} aria-hidden="true" />;
    case 'assistant':
      return <IconSparkles size={16} strokeWidth={1.5} aria-hidden="true" />;
    default:
      return <IconHistory size={16} strokeWidth={1.5} aria-hidden="true" />;
  }
}

function formatAuditAction(action: string): string {
  const cleaned = action.replace(/^[a-z]+\./i, '').replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return action;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function formatAuditDetails(details: Record<string, unknown> | undefined): string[] {
  if (!details) return [];
  return Object.entries(details)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .slice(0, 3)
    .map(([key, value]) => {
      const label = key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').toLowerCase();
      const rendered = typeof value === 'object' ? JSON.stringify(value) : String(value);
      return `${label}: ${rendered}`;
    });
}

function formatAuditTime(createdAt: Date | string): string {
  const date = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '—';
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${formatDisplayDate(date)} · ${time}`;
}

function matchesSearch(log: TeamAuditLog, term: string): boolean {
  if (!term) return true;
  const haystacks = [
    log.action,
    formatAuditAction(log.action),
    log.actorUsername,
    log.targetUsername ?? '',
    ...formatAuditDetails(log.details),
  ];
  return haystacks.some((value) => value.toLowerCase().includes(term));
}

export function TeamAuditPanel() {
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState<AuditCategory>('all');
  const [search, setSearch] = useState('');

  const auditQuery = useQuery({
    queryKey: ['teamAudit', page],
    queryFn: () => api.teams.auditLogs({ page, pageSize: PAGE_SIZE }),
    meta: { persist: false },
  });
  const data: TeamAuditLogListPayload = auditQuery.data ?? {
    logs: [],
    total: 0,
    page: 1,
    pageSize: PAGE_SIZE,
    totalPages: 1,
  };
  const isLoading = !auditQuery.data && auditQuery.isPending;
  const error = auditQuery.error instanceof Error ? auditQuery.error.message : auditQuery.error ? 'Failed to load audit log' : null;

  useEffect(() => {
    if (auditQuery.data && page > Math.max(1, auditQuery.data.totalPages)) {
      setPage(Math.max(1, auditQuery.data.totalPages));
    }
  }, [auditQuery.data, page]);

  const searchTerm = search.trim().toLowerCase();
  const filteredLogs = useMemo(
    () =>
      data.logs.filter((log) => {
        if (category !== 'all' && classifyAuditAction(log.action) !== category) return false;
        return matchesSearch(log, searchTerm);
      }),
    [data.logs, category, searchTerm],
  );
  const hasFilters = category !== 'all' || searchTerm.length > 0;

  if (isLoading) return <div aria-busy="true" aria-label="Loading audit log"><SkeletonRows count={4} height={56} /></div>;
  if (error) return <p className="team-panel__error" role="alert">{error}</p>;

  return (
    <div className="team-panel">
      <div className="team-panel__audit-toolbar">
        <div className="team-panel__audit-search">
          <IconSearch className="team-panel__audit-search-icon" size={14} strokeWidth={1.5} aria-hidden="true" />
          <Input
            aria-label="Filter audit log"
            className="team-panel__audit-search-input"
            type="search"
            placeholder="Search actor, target, or action…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="team-panel__audit-filters" role="group" aria-label="Audit category">
          {AUDIT_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`team-panel__audit-filter-btn ${category === item.id ? 'is-active' : ''}`}
              onClick={() => setCategory(item.id)}
              aria-pressed={category === item.id}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="team-panel__audit-summary">
          {hasFilters
            ? `${filteredLogs.length} of ${data.logs.length}`
            : `${data.total} entr${data.total === 1 ? 'y' : 'ies'}`}
        </span>
      </div>

      <ul className="team-panel__audit-list">
        {filteredLogs.map((log) => {
          const detailTags = formatAuditDetails(log.details);
          return (
            <li key={log.id} className="team-panel__audit-row">
              <div className="team-panel__audit-icon">
                {getAuditIcon(log.action)}
              </div>
              <div className="team-panel__audit-body">
                <div className="team-panel__audit-headline">
                  <span className="team-panel__audit-action">{formatAuditAction(log.action)}</span>
                  <span className="team-panel__audit-actor">
                    by @{log.actorUsername}
                    {log.targetUsername ? ` → @${log.targetUsername}` : ''}
                  </span>
                </div>
                {detailTags.length > 0 && (
                  <div className="team-panel__audit-details">
                    {detailTags.map((tag) => (
                      <span key={tag} className="team-panel__audit-tag">{tag}</span>
                    ))}
                  </div>
                )}
              </div>
              <time className="team-panel__audit-time" dateTime={new Date(log.createdAt).toISOString()}>
                {formatAuditTime(log.createdAt)}
              </time>
            </li>
          );
        })}
        {filteredLogs.length === 0 && (
          <li className="team-panel__empty">
            {hasFilters ? 'No audit entries match the current filters.' : 'No audit entries yet.'}
          </li>
        )}
      </ul>

      <Pagination
        page={page}
        totalPages={data.totalPages}
        onPageChange={setPage}
        disabled={isLoading}
      />
    </div>
  );
}
