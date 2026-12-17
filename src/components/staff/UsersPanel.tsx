import { useEffect, useMemo, useState } from 'react';
import { IconEye, IconFilter, IconSearch, IconTrash, IconUser } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import type {
  PublicUser,
  StaffUserSubscriptionStatus,
  SubscriptionTier,
  UserRole,
} from '@common';
import { BADGES, SUBSCRIPTION_TIERS } from '@common';
import { BulkActionBar, Button, Checkbox, ConfirmDialog, Input, Modal, Pagination, PunishModal, Select, Skeleton, SkeletonRows, UsernameDisplay, useBulkSelection } from '../common';
import { StaffUserDetailView } from './StaffUserDetailView';
import { SetPasswordModal } from './SetPasswordModal';
import { getBadgeIcon } from '../../lib/badges';
import type { StaffUserRouteState, StaffUserTab } from '../../lib/dashboardRoutes';
import './UsersPanel.css';

const PAGE_SIZE = 20;

function getTierName(tier: SubscriptionTier): string {
  return BADGES.find((badge) => badge.id === tier)?.name ?? tier;
}

const TIER_OPTIONS = [
  { value: '', label: 'Any subscription' },
  ...SUBSCRIPTION_TIERS.map((tier) => ({ value: tier, label: getTierName(tier) })),
];

const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'none', label: 'No subscription' },
];

const ROLE_OPTIONS = [
  { value: '', label: 'Any role' },
  { value: 'user', label: 'User' },
  { value: 'staff', label: 'Staff' },
];

type Filters = {
  search: string;
  role: '' | UserRole;
  tier: '' | SubscriptionTier;
  status: '' | StaffUserSubscriptionStatus;
};

const EMPTY_FILTERS: Filters = { search: '', role: '', tier: '', status: '' };

type PagedUsers = {
  users: PublicUser[];
  total: number;
  totalPages: number;
};

type Props = {
  routeUser?: StaffUserRouteState | null;
  onRouteUserChange?: (user: StaffUserRouteState | null) => void;
};

export const UsersPanel = ({ routeUser, onRouteUserChange }: Props) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [punishTarget, setPunishTarget] = useState<PublicUser | null>(null);
  const routeUuid = routeUser?.uuid ?? null;
  const [passwordTarget, setPasswordTarget] = useState<PublicUser | null>(null);
  const userSelection = useBulkSelection<string>();
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [isBulkWorking, setIsBulkWorking] = useState(false);
  const [isBulkRoleOpen, setIsBulkRoleOpen] = useState(false);
  const [bulkRole, setBulkRole] = useState<UserRole>('user');
  const [isBulkPunishOpen, setIsBulkPunishOpen] = useState(false);
  const [bulkPunishReason, setBulkPunishReason] = useState('');
  const [bulkPunishMinutes, setBulkPunishMinutes] = useState('60');
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);

  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedSearch(filters.search.trim());
    }, 300);
    return () => clearTimeout(handle);
  }, [filters.search]);

  const listQuery = useQuery({
    queryKey: ['staff', 'users', { debouncedSearch, role: filters.role, tier: filters.tier, status: filters.status, page }],
    queryFn: () => api.staff.listUsers({
      search: debouncedSearch || undefined,
      role: filters.role || undefined,
      tier: filters.tier || undefined,
      status: filters.status || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
  });
  const data: PagedUsers = listQuery.data ? { users: listQuery.data.users, total: listQuery.data.total, totalPages: listQuery.data.totalPages } : { users: [], total: 0, totalPages: 1 };
  const isLoading = !listQuery.data && listQuery.isPending;
  const error = listQuery.error instanceof Error ? listQuery.error.message : listQuery.error ? 'Failed to load users' : null;

  const viewedUserQuery = useQuery({
    queryKey: ['users', 'byUuid', routeUuid],
    queryFn: async () => (await api.users.getByUuid(routeUuid!)).user,
    enabled: !!routeUuid,
  });
  const viewedUser = viewedUserQuery.data ?? null;
  const isLoadingViewedUser = !!routeUuid && !viewedUserQuery.data && viewedUserQuery.isPending;

  const hasFilters = useMemo(
    () => Object.values(filters).some((value) => value !== ''),
    [filters],
  );

  const updateFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const replaceUser = () => {
    void listQuery.refetch();
  };

  const visibleUserIds = data.users.map((u) => u.uuid);
  const allVisibleUsersSelected = visibleUserIds.length > 0 && visibleUserIds.every((id) => userSelection.isSelected(id));

  const handleBulkRole = async () => {
    const ids = Array.from(userSelection.selectedIds);
    if (ids.length === 0) return;
    setIsBulkWorking(true);
    setBulkError(null);
    const results = await Promise.allSettled(
      ids.map((uuid) => api.staff.updateRole(uuid, { role: bulkRole })),
    );
    const failed = ids.filter((_, index) => results[index]?.status === 'rejected');
    await queryClient.invalidateQueries({ queryKey: ['staff', 'users'] });
    if (failed.length > 0) {
      userSelection.setSelectedIds(new Set(failed));
      setBulkError(`Failed to update role for ${failed.length} of ${ids.length} users`);
    } else {
      userSelection.clear();
      setIsBulkRoleOpen(false);
    }
    setIsBulkWorking(false);
  };

  const handleBulkPunish = async () => {
    const ids = Array.from(userSelection.selectedIds);
    const reason = bulkPunishReason.trim();
    const durationMinutes = Number(bulkPunishMinutes);
    if (ids.length === 0 || !reason) return;
    setIsBulkWorking(true);
    setBulkError(null);
    const results = await Promise.allSettled(
      ids.map((userUuid) => api.staff.punishments.issue({
        userUuid,
        reason,
        durationMinutes: Number.isFinite(durationMinutes) && durationMinutes > 0 ? durationMinutes : undefined,
      })),
    );
    const failed = ids.filter((_, index) => results[index]?.status === 'rejected');
    await queryClient.invalidateQueries({ queryKey: ['staff', 'users'] });
    if (failed.length > 0) {
      userSelection.setSelectedIds(new Set(failed));
      setBulkError(`Failed to punish ${failed.length} of ${ids.length} users`);
    } else {
      userSelection.clear();
      setBulkPunishReason('');
      setIsBulkPunishOpen(false);
    }
    setIsBulkWorking(false);
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(userSelection.selectedIds);
    if (ids.length === 0) return;
    setIsBulkWorking(true);
    setBulkError(null);
    const results = await Promise.allSettled(
      ids.map((uuid) => api.staff.deleteUser(uuid)),
    );
    const failed = ids.filter((_, index) => results[index]?.status === 'rejected');
    await queryClient.invalidateQueries({ queryKey: ['staff', 'users'] });
    if (failed.length > 0) {
      userSelection.setSelectedIds(new Set(failed));
      setBulkError(`Failed to delete ${failed.length} of ${ids.length} users`);
    } else {
      userSelection.clear();
    }
    setIsBulkDeleteOpen(false);
    setIsBulkWorking(false);
  };

  if (routeUuid && !viewedUser) {
    return (
      <div>
        {isLoadingViewedUser ? <div aria-busy="true" aria-label="Loading user"><SkeletonRows count={3} height={56} /></div> : <p className="users-panel__hint">User not found.</p>}
        <Button variant="secondary" onClick={() => onRouteUserChange?.(null)}>Back</Button>
      </div>
    );
  }

  if (viewedUser && routeUuid) {
    return (
      <StaffUserDetailView
        user={viewedUser}
        tab={routeUser?.tab}
        onTabChange={(tab: StaffUserTab) => onRouteUserChange?.({ uuid: routeUuid!, tab })}
        onBack={() => onRouteUserChange?.(null)}
      />
    );
  }

  return (
    <div className="users-panel">
      <div className="users-panel__filters">
        <Input
          className="users-panel__search"
          type="text"
          placeholder="Search by username or UUID..."
          value={filters.search}
          onChange={(event) => updateFilter('search', event.target.value)}
          aria-label="Search users"
        />
        <div className="users-panel__filter-row">
          <div className="users-panel__filter-icon" aria-hidden="true">
            <IconFilter size={16} />
          </div>
          <Select
            className="users-panel__filter"
            aria-label="Filter by role"
            value={filters.role}
            onChange={(event) => updateFilter('role', event.target.value as Filters['role'])}
            options={ROLE_OPTIONS}
          />
          <Select
            className="users-panel__filter"
            aria-label="Filter by subscription tier"
            value={filters.tier}
            onChange={(event) => updateFilter('tier', event.target.value as Filters['tier'])}
            options={TIER_OPTIONS}
          />
          <Select
            className="users-panel__filter"
            aria-label="Filter by subscription status"
            value={filters.status}
            onChange={(event) => updateFilter('status', event.target.value as Filters['status'])}
            options={STATUS_OPTIONS}
          />
          {hasFilters && (
            <Button variant="secondary" onClick={clearFilters} className="users-panel__clear">
              Clear
            </Button>
          )}
        </div>
      </div>

      {(error || bulkError) && <div className="users-panel__error" role="alert">{bulkError ?? error}</div>}

      <div className="users-panel__summary">
        <span>
          {isLoading ? <Skeleton width={96} height={14} /> : `${data.total} user${data.total === 1 ? '' : 's'} found`}
        </span>
        <span className="users-panel__page-indicator">
          Page {page} of {data.totalPages}
        </span>
      </div>

      {!isLoading && data.users.length > 0 && (
        <BulkActionBar
          selectedCount={userSelection.count}
          totalCount={data.users.length}
          allSelected={allVisibleUsersSelected}
          onToggleAll={() => userSelection.toggleAll(visibleUserIds)}
          onClear={userSelection.clear}
          disabled={isBulkWorking}
        >
          <Button variant="secondary" onClick={() => setIsBulkRoleOpen(true)} disabled={isBulkWorking}>
            Set role
          </Button>
          <Button variant="secondary" onClick={() => setIsBulkPunishOpen(true)} disabled={isBulkWorking}>
            Punish
          </Button>
          <Button variant="danger" onClick={() => setIsBulkDeleteOpen(true)} disabled={isBulkWorking}>
            <IconTrash size={16} /> Delete
          </Button>
        </BulkActionBar>
      )}

      {isLoading ? (
        <div aria-busy="true" aria-label="Loading users"><SkeletonRows count={5} height={56} /></div>
      ) : data.users.length === 0 ? (
        <p className="users-panel__hint">
          <IconSearch size={18} /> No users match your search.
        </p>
      ) : (
        <ul className="users-panel__list">
          {data.users.map((user) => (
            <li
              key={user.uuid}
              className={`users-panel__item${userSelection.isSelected(user.uuid) ? ' users-panel__item--selected' : ''}`}
            >
              <div className="users-panel__itemLeft">
                <Checkbox
                  checked={userSelection.isSelected(user.uuid)}
                  onChange={() => userSelection.toggle(user.uuid)}
                  aria-label={`Select ${user.username}`}
                />
                <div className="users-panel__identity">
                  <UsernameDisplay username={user.username} badges={user.badges} country={user.country} avatarUrl={user.avatarUrl} />
                  <span className="users-panel__uuid">{user.uuid}</span>
                  <div className="users-panel__meta">
                    <span className={`users-panel__roleTag users-panel__roleTag--${user.role}`}>
                      {user.role}
                    </span>
                    {user.subscription ? (
                      <span className="users-panel__subscription">
                        <span className="users-panel__subscriptionIcon">
                          {getBadgeIcon(user.subscription.tier)}
                        </span>
                        {getTierName(user.subscription.tier)}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="users-panel__actions">
                <Button
                  variant="secondary"
                  onClick={() => navigate(`/dashboard/profile/${user.uuid}`)}
                >
                  <IconUser size={16} aria-hidden="true" /> Profile
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => onRouteUserChange?.({ uuid: user.uuid })}
                >
                  <IconEye size={16} /> View
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Pagination
        page={page}
        totalPages={data.totalPages}
        onPageChange={setPage}
        disabled={isLoading}
      />

      {punishTarget && (
        <PunishModal
          isOpen={!!punishTarget}
          userUuid={punishTarget.uuid}
          username={punishTarget.username}
          onClose={() => setPunishTarget(null)}
          onPunish={() => {
            setPunishTarget(null);
            void listQuery.refetch();
          }}
        />
      )}


      {passwordTarget && (
        <SetPasswordModal
          isOpen={!!passwordTarget}
          userUuid={passwordTarget.uuid}
          username={passwordTarget.username}
          onClose={() => setPasswordTarget(null)}
          onChanged={(updated) => {
            if (updated) replaceUser();
            setPasswordTarget(null);
          }}
        />
      )}

      <Modal
        isOpen={isBulkRoleOpen}
        onClose={() => setIsBulkRoleOpen(false)}
        onConfirm={() => void handleBulkRole()}
        title={`Set role for ${userSelection.count} user${userSelection.count === 1 ? '' : 's'}`}
        confirmText={isBulkWorking ? 'Saving...' : 'Apply'}
        cancelText="Cancel"
        confirmDisabled={isBulkWorking}
      >
        <Select
          label="Role"
          value={bulkRole}
          onChange={(event) => setBulkRole(event.target.value as UserRole)}
          options={[
            { value: 'user', label: 'User' },
            { value: 'staff', label: 'Staff' },
          ]}
          fullWidth
        />
      </Modal>

      <Modal
        isOpen={isBulkPunishOpen}
        onClose={() => setIsBulkPunishOpen(false)}
        onConfirm={() => void handleBulkPunish()}
        title={`Punish ${userSelection.count} user${userSelection.count === 1 ? '' : 's'}`}
        confirmText={isBulkWorking ? 'Applying...' : 'Punish'}
        cancelText="Cancel"
        confirmDisabled={!bulkPunishReason.trim() || isBulkWorking}
        isDangerous
      >
        <div className="users-panel__bulkForm">
          <Input
            label="Reason"
            value={bulkPunishReason}
            onChange={(event) => setBulkPunishReason(event.target.value)}
            placeholder="Reason for punishment"
            fullWidth
          />
          <Input
            label="Duration (minutes, optional)"
            type="number"
            min={1}
            value={bulkPunishMinutes}
            onChange={(event) => setBulkPunishMinutes(event.target.value)}
            fullWidth
          />
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={isBulkDeleteOpen}
        onCancel={() => setIsBulkDeleteOpen(false)}
        onConfirm={() => void handleBulkDelete()}
        title={`Delete ${userSelection.count} user${userSelection.count === 1 ? '' : 's'}?`}
        confirmText={isBulkWorking ? 'Deleting...' : 'Delete'}
        cancelText="Cancel"
        isDangerous
      >
        <p>This permanently deletes the selected accounts and cannot be undone.</p>
      </ConfirmDialog>
    </div>
  );
};

export default UsersPanel;
