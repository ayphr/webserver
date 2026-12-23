import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import {
  Avatar,
  Button,
  Checkbox,
  Input,
  Modal,
  ProgressBar,
  PunishModal,
  Select,
  Skeleton,
  SkeletonRows,
  createTabKeyDownHandler,
} from '../common';
import { IconArrowLeft, IconSettings, IconTrash } from '@tabler/icons-react';
import type { PublicUser, Team } from '@common';
import { PLAN_NAMES, SUBSCRIPTION_TIERS } from '@common';
import { formatDisplayDate } from '../../lib/date';
import type { StaffUserTab } from '../../lib/dashboardRoutes';
import '../common/Tabs.css';

type TeamEntry = { team: Team; role: string };

type Props = {
  user: PublicUser;
  onBack: () => void;
  tab?: StaffUserTab;
  onTabChange?: (tab: StaffUserTab) => void;
};

export function StaffUserDetailView({ user, onBack, tab: routeTab, onTabChange }: Props) {
  const [internalTab, setInternalTab] = useState<StaffUserTab>('overview');
  const tab = routeTab ?? internalTab;
  const selectTab = (next: StaffUserTab) => {
    if (routeTab === undefined) setInternalTab(next);
    onTabChange?.(next);
  };
  const tabIdPrefix = useId();
  const handleTabsKeyDown = createTabKeyDownHandler<StaffUserTab>(selectTab);

  const queryClient = useQueryClient();
  const teamsQuery = useQuery({ queryKey: ['staff', 'user', user.uuid, 'teams'], queryFn: () => api.staff.users.teams(user.uuid) });
  const creditsQuery = useQuery({ queryKey: ['staff', 'user', user.uuid, 'credits'], queryFn: () => api.staff.users.credits(user.uuid) });
  const devicesQuery = useQuery({ queryKey: ['staff', 'user', user.uuid, 'devices'], queryFn: () => api.staff.users.devices(user.uuid) });
  const locationsQuery = useQuery({ queryKey: ['staff', 'user', user.uuid, 'locations'], queryFn: () => api.staff.users.locations(user.uuid) });
  const teams = teamsQuery.data ?? [];
  const credits = creditsQuery.data ?? null;
  const devices = {
    count: devicesQuery.data?.length ?? 0,
    dataPoints: (devicesQuery.data ?? []).reduce((sum, dev) => sum + (dev.dataPointCount ?? 0), 0),
  };
  const locations = locationsQuery.data?.length ?? 0;
  const loading = [teamsQuery, creditsQuery, devicesQuery, locationsQuery].some((q) => !q.data && q.isPending);

  const [modalTeam, setModalTeam] = useState<TeamEntry | null>(null);
  const [modalRole, setModalRole] = useState('member');
  const [modalTier, setModalTier] = useState<string>('');
  const [modalGifted, setModalGifted] = useState(false);
  const [modalGrantAmount, setModalGrantAmount] = useState('');
  const [modalGrantReason, setModalGrantReason] = useState('');
  const [grantingCredits, setGrantingCredits] = useState(false);
  const [grantSuccess, setGrantSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isPunishOpen, setIsPunishOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [teamConfirmation, setTeamConfirmation] = useState<{ title: string; message: string; action: () => void } | null>(null);

  const load = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['staff', 'user', user.uuid] }),
      queryClient.invalidateQueries({ queryKey: ['users', 'byUuid', user.uuid] }),
      queryClient.invalidateQueries({ queryKey: ['staff', 'users'] }),
    ]);
  };

  const openModal = (entry: TeamEntry) => {
    setActionError(null);
    setGrantSuccess(null);
    setModalGrantAmount('');
    setModalGrantReason('');
    setModalTeam(entry);
    setModalRole(entry.role);
    setModalTier(entry.team.tier);
    setModalGifted(Boolean(entry.team.gifted));
  };

  const grantCredits = async () => {
    if (!modalTeam) return;
    const amount = Number(modalGrantAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setActionError('Enter a positive credit amount to grant.');
      return;
    }
    setGrantingCredits(true);
    setActionError(null);
    setGrantSuccess(null);
    try {
      const updated = await api.staff.teams.grantCredits(modalTeam.team.id, {
        amount,
        reason: modalGrantReason.trim() || undefined,
      });
      setModalGrantAmount('');
      setModalGrantReason('');
      setGrantSuccess(`Granted ${amount} additional credits (${updated.additional} / ${updated.additionalLimit}).`);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to grant credits');
    } finally {
      setGrantingCredits(false);
    }
  };

  const saveModal = async () => {
    if (!modalTeam) return;
    setSaving(true);
    setActionError(null);
    try {
      await api.staff.teams.update(modalTeam.team.id, {
        tier: modalTier,
        gifted: modalGifted,
      });
      await api.staff.teams.updateMemberRole(modalTeam.team.id, user.uuid, modalRole);
      setModalTeam(null);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const removeMember = async () => {
    if (!modalTeam) return;
    setSaving(true);
    setActionError(null);
    try {
      await api.staff.teams.removeMember(modalTeam.team.id, user.uuid);
      setModalTeam(null);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove');
    } finally {
      setSaving(false);
    }
  };

  const deleteTeam = async () => {
    if (!modalTeam) return;
    setSaving(true);
    setActionError(null);
    try {
      await api.staff.teams.delete(modalTeam.team.id);
      setModalTeam(null);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete');
    } finally {
      setSaving(false);
    }
  };

  const deleteUser = async () => {
    setSaving(true);
    setActionError(null);
    try {
      await api.staff.deleteUser(user.uuid);
      onBack();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete user');
    } finally {
      setSaving(false);
      setIsDeleteOpen(false);
    }
  };

  const activeTeamName = user.teamId
    ? (teams.find((entry) => entry.team.id === user.teamId)?.team.name ?? user.teamId)
    : 'None selected';

  const tabs: { id: StaffUserTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'teams', label: `Teams (${teams.length})` },
    { id: 'usage', label: 'Usage' },
    { id: 'actions', label: 'Actions' },
  ];

  return (
    <div className="staff-user-detail">
      <div className="staff-user-detail__header">
        <Button variant="secondary" onClick={onBack}>
          <IconArrowLeft size={16} /> Back
        </Button>
        <div className="staff-user-detail__identity">
          <Avatar username={user.username} avatarUrl={user.avatarUrl} size={40} />
          <div className="staff-user-detail__identityText">
            <div className="staff-user-detail__nameRow">
              <h2>{user.username}</h2>
              <span className={`staff-user-detail__roleBadge${user.role === 'staff' ? ' is-staff' : ''}`}>
                {user.role === 'staff' ? 'Staff' : 'User'}
              </span>
            </div>
            <span className="staff-user-detail__uuid">{user.uuid}</span>
          </div>
        </div>
      </div>

      <div className="ui-tabs" role="tablist" aria-label="User sections" onKeyDown={handleTabsKeyDown}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            data-tab-id={t.id}
            aria-selected={tab === t.id}
            aria-controls={`${tabIdPrefix}-panel-${t.id}`}
            id={`${tabIdPrefix}-tab-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={`ui-tab${tab === t.id ? ' ui-tab--active' : ''}`}
            onClick={() => selectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="staff-user-detail__skeleton" aria-busy="true" aria-label="Loading user">
          <Skeleton width={180} height={24} />
          <SkeletonRows count={4} height={56} />
        </div>
      ) : (
        <>
          {tab === 'overview' && (
            <div
              className="staff-user-detail__panel ui-tab-panel"
              role="tabpanel"
              id={`${tabIdPrefix}-panel-overview`}
              aria-labelledby={`${tabIdPrefix}-tab-overview`}
              tabIndex={0}
            >
              <section className="staff-user-detail__section">
                <h3 className="staff-user-detail__sectionTitle">Account</h3>
                <div className="staff-user-detail__grid">
                  <div className="staff-user-detail__stat">
                    <span>Role</span>
                    <strong>{user.role === 'staff' ? 'Staff' : 'User'}</strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Member since</span>
                    <strong className="staff-user-detail__mono">{formatDisplayDate(user.createdAt)}</strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Active team</span>
                    <strong>{activeTeamName}</strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Badges</span>
                    <strong>{user.badges?.length ? user.badges.join(', ') : 'None'}</strong>
                  </div>
                </div>
              </section>

              <section className="staff-user-detail__section">
                <h3 className="staff-user-detail__sectionTitle">Resources</h3>
                <div className="staff-user-detail__grid">
                  <div className="staff-user-detail__stat">
                    <span>Teams</span>
                    <strong className="staff-user-detail__mono">{teams.length}</strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Devices</span>
                    <strong className="staff-user-detail__mono">{devices.count}</strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Locations</span>
                    <strong className="staff-user-detail__mono">{locations}</strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Available credits</span>
                    <strong className="staff-user-detail__mono">
                      {credits ? credits.available.toLocaleString() : '—'}
                    </strong>
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === 'teams' && (
            <div
              className="staff-user-detail__panel ui-tab-panel"
              role="tabpanel"
              id={`${tabIdPrefix}-panel-teams`}
              aria-labelledby={`${tabIdPrefix}-tab-teams`}
              tabIndex={0}
            >
              {teams.length === 0 ? (
                <div className="staff-user-detail__empty">This user is not a member of any team</div>
              ) : (
                <ul className="staff-user-detail__teamList">
                  {teams.map((entry) => (
                    <li key={entry.team.id} className="staff-user-detail__teamRow">
                      <div className="staff-user-detail__teamInfo">
                        <div className="staff-user-detail__teamTitleRow">
                          <strong>{entry.team.name ?? 'Unnamed team'}</strong>
                          {entry.team.gifted && (
                            <span className="staff-user-detail__tag">Gifted</span>
                          )}
                        </div>
                        <div className="staff-user-detail__teamMeta">
                          <span><b>Plan</b>{PLAN_NAMES[entry.team.tier]}</span>
                          <span><b>Role</b>{entry.role}</span>
                          <span><b>Team ID</b><code className="staff-user-detail__mono">{entry.team.id}</code></span>
                        </div>
                      </div>
                      <Button variant="secondary" onClick={() => openModal(entry)}>
                        <IconSettings size={16} /> Manage
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === 'usage' && (
            <div
              className="staff-user-detail__panel ui-tab-panel"
              role="tabpanel"
              id={`${tabIdPrefix}-panel-usage`}
              aria-labelledby={`${tabIdPrefix}-tab-usage`}
              tabIndex={0}
            >
              {credits && (
                <section className="staff-user-detail__section">
                  <h3 className="staff-user-detail__sectionTitle">Credits</h3>
                  <div className="staff-user-detail__usageBars">
                    <div className="staff-user-detail__usageBarRow">
                      <div className="staff-user-detail__usageBarHead">
                        <span>Monthly allowance</span>
                        <span className="staff-user-detail__mono">
                          {credits.monthlyUsed.toLocaleString()} / {credits.monthlyAllowance.toLocaleString()}
                        </span>
                      </div>
                      <ProgressBar value={credits.monthlyUsed} max={credits.monthlyAllowance || 1} />
                    </div>
                    <div className="staff-user-detail__usageBarRow">
                      <div className="staff-user-detail__usageBarHead">
                        <span>Additional credits</span>
                        <span className="staff-user-detail__mono">
                          {credits.additional.toLocaleString()} / {credits.additionalLimit.toLocaleString()}
                        </span>
                      </div>
                      <ProgressBar value={credits.additional} max={credits.additionalLimit || 1} />
                    </div>
                  </div>
                </section>
              )}

              <section className="staff-user-detail__section">
                <h3 className="staff-user-detail__sectionTitle">Totals</h3>
                <div className="staff-user-detail__grid">
                  <div className="staff-user-detail__stat">
                    <span>Plan</span>
                    <strong>{credits?.plan ?? 'Free'}</strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Available credits</span>
                    <strong className="staff-user-detail__mono">
                      {credits ? credits.available.toLocaleString() : '—'}
                    </strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Devices</span>
                    <strong className="staff-user-detail__mono">{devices.count.toLocaleString()}</strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Data points</span>
                    <strong className="staff-user-detail__mono">{devices.dataPoints.toLocaleString()}</strong>
                  </div>
                  <div className="staff-user-detail__stat">
                    <span>Locations</span>
                    <strong className="staff-user-detail__mono">{locations.toLocaleString()}</strong>
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === 'actions' && (
            <div
              className="staff-user-detail__panel ui-tab-panel"
              role="tabpanel"
              id={`${tabIdPrefix}-panel-actions`}
              aria-labelledby={`${tabIdPrefix}-tab-actions`}
              tabIndex={0}
            >
              <div className="staff-user-detail__actionList">
                <div className="staff-user-detail__actionRow">
                  <div className="staff-user-detail__actionText">
                    <strong>Staff access</strong>
                    <span>Control whether this user can access staff tools</span>
                  </div>
                  <Select
                    aria-label="Staff access"
                    value={user.role}
                    onChange={async (e) => {
                      setActionError(null);
                      try {
                        await api.staff.updateRole(user.uuid, { role: e.target.value as 'user' | 'staff' });
                        await load();
                      } catch (err) {
                        setActionError(err instanceof Error ? err.message : 'Failed to update role');
                      }
                    }}
                    options={[
                      { value: 'user', label: 'User' },
                      { value: 'staff', label: 'Staff' },
                    ]}
                  />
                </div>

                <div className="staff-user-detail__actionRow">
                  <div className="staff-user-detail__actionText">
                    <strong>Punishment</strong>
                    <span>Restrict this user&apos;s access with a timed punishment</span>
                  </div>
                  <Button variant="danger" onClick={() => setIsPunishOpen(true)}>
                    Punish user
                  </Button>
                </div>

                <div className="staff-user-detail__actionRow staff-user-detail__actionRow--danger">
                  <div className="staff-user-detail__actionText">
                    <strong>Delete user</strong>
                    <span>Permanently remove this user and their account data</span>
                  </div>
                  <Button variant="danger" onClick={() => setIsDeleteOpen(true)}>
                    Delete user
                  </Button>
                </div>
              </div>

              {actionError && <p className="staff-user-detail__error" role="alert">{actionError}</p>}
            </div>
          )}
        </>
      )}

      <Modal isOpen={!!modalTeam} onClose={() => setModalTeam(null)} title="Manage team membership">
        {modalTeam && (
          <div className="staff-team-modal">
            <div className="staff-team-modal__summary">
              <strong>{modalTeam.team.name ?? 'Unnamed team'}</strong>
              <span className="staff-user-detail__mono">{modalTeam.team.id}</span>
            </div>

            <div className="staff-team-modal__fields">
              <Select
                label="Role in team"
                value={modalRole}
                onChange={(e) => setModalRole(e.target.value)}
                options={[
                  { value: 'member', label: 'Member' },
                  { value: 'helper', label: 'Helper' },
                  { value: 'manager', label: 'Manager' },
                ]}
                fullWidth
              />

              <Select
                label="Plan tier"
                value={modalTier}
                onChange={(e) => setModalTier(e.target.value)}
                options={(['free', ...SUBSCRIPTION_TIERS] as const).map((t) => ({ value: t, label: PLAN_NAMES[t] }))}
                fullWidth
              />

              <Checkbox
                label="Gifted plan (not billed)"
                checked={modalGifted}
                onChange={(e) => setModalGifted(e.target.checked)}
              />
            </div>

            <div className="staff-team-modal__credits">
              <div className="staff-team-modal__credits-head">
                <strong>Grant additional credits</strong>
                <span>
                  Current: {modalTeam.team.credits?.additional ?? 0}
                </span>
              </div>
              <div className="staff-team-modal__credits-row">
                <Input
                  type="number"
                  label="Credits"
                  min={1}
                  step="any"
                  placeholder="100"
                  value={modalGrantAmount}
                  onChange={(e) => setModalGrantAmount(e.target.value)}
                />
                <Input
                  type="text"
                  label="Reason (optional)"
                  placeholder="staff_grant"
                  value={modalGrantReason}
                  onChange={(e) => setModalGrantReason(e.target.value)}
                />
              </div>
              <div className="staff-team-modal__credits-actions">
                <Button
                  variant="secondary"
                  onClick={() => void grantCredits()}
                  isLoading={grantingCredits}
                  disabled={saving || grantingCredits || !modalGrantAmount.trim()}
                >
                  Grant credits
                </Button>
                {grantSuccess && <span className="staff-team-modal__success" role="status">{grantSuccess}</span>}
              </div>
            </div>

            {actionError && <p className="staff-user-detail__error" role="alert">{actionError}</p>}

            <div className="staff-team-modal__footer">
              <div className="staff-team-modal__dangerActions">
                <Button
                  variant="secondary"
                  onClick={() => setTeamConfirmation({
                    title: 'Remove from team?',
                    message: `${user.username} will lose access to ${modalTeam.team.name ?? 'this team'}.`,
                    action: () => void removeMember(),
                  })}
                  disabled={saving}
                >
                  Remove user
                </Button>
                <Button
                  variant="danger"
                  onClick={() => setTeamConfirmation({
                    title: 'Delete team?',
                    message: `This permanently deletes ${modalTeam.team.name ?? 'this team'} for all members.`,
                    action: () => void deleteTeam(),
                  })}
                  disabled={saving}
                >
                  <IconTrash size={16} /> Delete team
                </Button>
              </div>
              <div className="staff-team-modal__saveActions">
                <Button variant="secondary" onClick={() => setModalTeam(null)} disabled={saving}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={() => void saveModal()} isLoading={saving} disabled={saving}>
                  Save
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <PunishModal
        isOpen={isPunishOpen}
        userUuid={user.uuid}
        username={user.username}
        onClose={() => setIsPunishOpen(false)}
        onPunish={() => setIsPunishOpen(false)}
      />

      <Modal
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        onConfirm={() => void deleteUser()}
        title="Delete user?"
        confirmText="Delete user"
        cancelText="Cancel"
        isDangerous
      >
        <p>This permanently deletes <strong>{user.username}</strong> and cannot be undone.</p>
      </Modal>

      <Modal
        isOpen={teamConfirmation !== null}
        onClose={() => setTeamConfirmation(null)}
        onConfirm={() => {
          const action = teamConfirmation?.action;
          setTeamConfirmation(null);
          action?.();
        }}
        title={teamConfirmation?.title}
        confirmText="Continue"
        cancelText="Cancel"
        isDangerous
      >
        <p>{teamConfirmation?.message}</p>
      </Modal>
    </div>
  );
}
