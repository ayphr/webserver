import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query';
import { clearAccountQueryCache } from '../../lib/query/cacheLifecycle';
import { Button, createTabKeyDownHandler, Input, Modal, Select, ProgressBar, SkeletonCards, SkeletonRows, Tooltip } from '../common';
import { IconUserPlus, IconEdit, IconCoin, IconDeviceDesktop, IconMapPin, IconDatabase, IconPlus, IconExternalLink, IconCopy, IconArrowsExchange } from '@tabler/icons-react';
import type { Team, TeamMember, TeamRole, TeamInvite, CreditBalance, SubscriptionTier, SubscriptionPlan, BillingInterval, TeamSubscriptionPayload } from '@common';
import { PLAN_NAMES } from '@common';
import { getPlanFeatures } from '@common/utils/plans';
import { formatDisplayDate, toDate } from '../../lib/date';
import { getBadgeIcon } from '../../lib/badges';
import type { TeamSection } from '../../lib/dashboardRoutes';
import { TeamAuditPanel } from './TeamAuditPanel';
import { TeamStatsPanel } from './TeamStatsPanel';
import '../common/Tabs.css';
import './TeamPanel.css';

const ROLE_OPTIONS = [
  { value: 'member', label: 'Member' },
  { value: 'helper', label: 'Helper' },
  { value: 'manager', label: 'Manager' },
];

const PAID_TIERS: SubscriptionTier[] = ['plus', 'pro', 'business'];
const TEAM_LIMIT = 3;

const INTERVAL_OPTIONS = [
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
];

function formatPlanPrice(plan: SubscriptionPlan): string {
  if (plan.amount == null) return 'Pricing unavailable';
  const amount = plan.amount / 100;
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: plan.currency ?? 'aud',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

type TeamPanelProps = {
  isManager?: boolean;
  userUuid?: string;
  initialTab?: TeamSection;
  onTabChange?: (tab: TeamSection) => void;
};

type TeamTab = TeamSection;

export function TeamPanel({ isManager = false, userUuid, initialTab, onTabChange }: TeamPanelProps) {
  const [team, setTeam] = useState<Team | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [editRole, setEditRole] = useState<TeamRole>('member');
  const [identifier, setIdentifier] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [memberActionError, setMemberActionError] = useState<string | null>(null);
  const [role, setRole] = useState<TeamRole>('member');
  const [requestedTab, setRequestedTab] = useState<TeamTab>('members');
  const canShowInitialTab = initialTab !== undefined
    && (isManager || (initialTab !== 'audit' && initialTab !== 'settings'));
  const activeTab: TeamTab = canShowInitialTab ? initialTab : requestedTab;
  const tabIdPrefix = useId();
  const selectTab = (tab: TeamTab) => {
    setRequestedTab(tab);
    onTabChange?.(tab);
  };
  const handleTabsKeyDown = createTabKeyDownHandler<TeamTab>(selectTab);
  const queryClient = useQueryClient();

  const [teamName, setTeamName] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);
  const [usageCredits] = useState<CreditBalance | null>(null);
  const [usageDevices] = useState<{ count: number; dataPoints: number }>({ count: 0, dataPoints: 0 });
  const [usageLocations] = useState(0);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSuccess, setNameSuccess] = useState<string | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [activeTeamId, setActiveTeamId] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [isSwitchTeamOpen, setIsSwitchTeamOpen] = useState(false);
  const [switchTeamId, setSwitchTeamId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [subscription, setSubscription] = useState<TeamSubscriptionPayload | null>(null);
  const [billingInterval, setBillingInterval] = useState<BillingInterval>('month');
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);
  const [checkoutTier, setCheckoutTier] = useState<SubscriptionTier | null>(null);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [showFreePlan, setShowFreePlan] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [copyInviteError, setCopyInviteError] = useState<{ id: string; message: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const copyResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirmation, setConfirmation] = useState<{ title: string; message: string; action: () => void } | null>(null);

  const teamQuery = useQuery({ queryKey: queryKeys.teams('me'), queryFn: () => api.teams.me() });
  const invitesQuery = useQuery({ queryKey: ['teams', 'invites'], queryFn: () => api.teams.listInvites(), enabled: !!teamQuery.data });

  useEffect(() => {
    if (teamQuery.data) {
       
      setTeam(teamQuery.data.team);
      setMembers(teamQuery.data.members);
      setTeamName(teamQuery.data.team.name ?? '');
    }
  }, [teamQuery.data]);
  useEffect(() => {
    if (invitesQuery.data) {
       
      setInvites(invitesQuery.data);
    }
  }, [invitesQuery.data]);

  const isLoading = !teamQuery.data && teamQuery.isPending;
  const queryError = teamQuery.error instanceof Error ? teamQuery.error.message : teamQuery.error ? 'Failed to load team' : null;
  const effectiveError = error ?? queryError;

  const load = async () => {
    setError(null);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.teams('me') }),
      queryClient.invalidateQueries({ queryKey: ['teams', 'invites'] }),
    ]);
  };

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => () => {
    if (copyResetRef.current) clearTimeout(copyResetRef.current);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [list, me] = await Promise.all([api.teams.listMine(), api.teams.me()]);
        if (cancelled) return;
        setTeams(list);
        setActiveTeamId(me.team.id);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'settings' || !team || team.managerUuid !== userUuid) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await api.teams.subscription();
        if (cancelled) return;
        setSubscription(data);
        if (data.team.billingInterval) {
          setBillingInterval(data.team.billingInterval);
        }
        setSubscriptionError(null);
      } catch (err) {
        if (cancelled) return;
        setSubscriptionError(err instanceof Error ? err.message : 'Failed to load plans');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTab, team, userUuid]);

  const usageCreditsQuery = useQuery({ queryKey: queryKeys.creditsMe(), queryFn: () => api.credits.me(), enabled: activeTab === 'usage' });
  const usageDevicesQuery = useQuery({ queryKey: queryKeys.devicesMine(), queryFn: () => api.devices.listMine(), enabled: activeTab === 'usage' });
  const usageLocationsQuery = useQuery({ queryKey: queryKeys.locationsMine(), queryFn: () => api.locations.listMine(), enabled: activeTab === 'usage' });
  const usageCreditsValue = usageCreditsQuery.data ?? usageCredits;
  const usageDevicesValue = usageDevicesQuery.data
    ? { count: usageDevicesQuery.data.length, dataPoints: usageDevicesQuery.data.reduce((sum, d) => sum + (d.dataPointCount ?? 0), 0) }
    : usageDevices;
  const usageLocationsValue = usageLocationsQuery.data ? usageLocationsQuery.data.length : usageLocations;

  const handleInvite = async (): Promise<boolean> => {
    const value = identifier.trim();
    if (!value) return false;
    setError(null);
    setInviteError(null);
    const isEmail = value.includes('@');
    try {
      await api.teams.addMember({
        username: isEmail ? undefined : value,
        email: isEmail ? value : undefined,
        role,
      });
      setIdentifier('');
      setRole('member');
      setIsInviteOpen(false);
      await load();
      return true;
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Failed to invite member');
      return false;
    }
  };

  const handleEditSave = async () => {
    if (!editingMember) return;
    setMemberActionError(null);
    try {
      await api.teams.updateRole(editingMember.uuid, { role: editRole });
      setEditingMember(null);
      await load();
    } catch (err) {
      setMemberActionError(err instanceof Error ? err.message : 'Failed to update role');
    }
  };

  const removeMember = async (member: TeamMember) => {
    setMemberActionError(null);
    try {
      await api.teams.removeMember(member.uuid);
      setEditingMember(null);
      await load();
    } catch (err) {
      setMemberActionError(err instanceof Error ? err.message : 'Failed to remove member');
    }
  };

  const handleDeleteTeam = async () => {
    if (!team) return;
    try {
      await api.teams.deleteTeam();
      await clearAccountQueryCache(queryClient);
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete team');
    }
  };

  const handleLeaveTeam = async () => {
    if (!team) return;
    try {
      await api.teams.removeMember(userUuid ?? '');
      await clearAccountQueryCache(queryClient);
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to leave team');
    }
  };

  const handleRevokeInvite = async (id: string) => {
    try {
      await api.teams.revokeInvite(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invite');
    }
  };

  const handleCopyInviteLink = async (invite: TeamInvite) => {
    const link = `${window.location.origin}/dashboard?invite=${encodeURIComponent(invite.token)}`;
    setCopyInviteError(null);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
      } else {
        // Fallback for browsers without the async clipboard API.
        const input = document.createElement('textarea');
        input.value = link;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(input);
        if (!copied) throw new Error('Copy is not supported in this browser');
      }
      setCopiedInviteId(invite.id);
      if (copyResetRef.current) clearTimeout(copyResetRef.current);
      copyResetRef.current = setTimeout(() => setCopiedInviteId(null), 2500);
    } catch (err) {
      setCopiedInviteId(null);
      setCopyInviteError({
        id: invite.id,
        message: err instanceof Error ? err.message : 'Failed to copy invite link',
      });
    }
  };

  const handleSaveName = async () => {
    const value = teamName.trim();
    if (!value) {
      setNameError('Name is required');
      return;
    }
    setIsSavingName(true);
    setNameError(null);
    setNameSuccess(null);
    try {
      const updated = await api.teams.updateTeam({ name: value });
      setTeam(updated);
      setTeamName(updated.name ?? value);
      setNameSuccess('Team name updated');
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Failed to update team name');
    } finally {
      setIsSavingName(false);
    }
  };

  const handleCreateTeam = async (): Promise<boolean> => {
    setIsCreating(true);
    setError(null);
    setCreateError(null);
    try {
      const created = await api.teams.createTeam(newTeamName.trim() || undefined);
      setTeams((current) => [...current, created]);
      setActiveTeamId(created.id);
      setIsCreateOpen(false);
      setNewTeamName('');
      await clearAccountQueryCache(queryClient);
      window.location.reload();
      return true;
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create team');
      return false;
    } finally {
      setIsCreating(false);
    }
  };

  const handleCheckout = async (tier: SubscriptionTier) => {
    const features = getPlanFeatures(tier);
    if (features.extraUserAddonPriceAud == null && features.maxUsers < members.length) {
      setConfirmation({
        title: 'Reduce team size?',
        message: `This plan allows ${features.maxUsers} member${features.maxUsers === 1 ? '' : 's'}, but this team has ${members.length}. Members over the limit will be removed. Continue?`,
        action: () => void handleCheckoutConfirmed(tier),
      });
      return;
    }
    await handleCheckoutConfirmed(tier);
  };

  const handleCheckoutConfirmed = async (tier: SubscriptionTier) => {
    setCheckoutTier(tier);
    setSubscriptionError(null);
    try {
      const url = await api.teams.subscriptionCheckout(tier, billingInterval);
      window.location.assign(url);
    } catch (err) {
      setSubscriptionError(err instanceof Error ? err.message : 'Failed to start checkout');
      setCheckoutTier(null);
    }
  };

  const handleFreePlan = async () => {
    if (members.length > 1) {
      setConfirmation({ title: 'Reduce team size?', message: `The Free plan allows 1 member, but this team has ${members.length}. Members over the limit will be removed. Continue?`, action: () => void handleFreePlanConfirmed() });
      return;
    }
    await handleFreePlanConfirmed();
  };

  const handleFreePlanConfirmed = async () => {
    setSubscriptionError(null);
    try {
      await api.teams.setFreePlan();
      window.location.reload();
    } catch (err) {
      setSubscriptionError(err instanceof Error ? err.message : 'Failed to change plan');
    }
  };

  const handlePortal = async () => {
    setIsOpeningPortal(true);
    setSubscriptionError(null);
    try {
      const url = await api.teams.subscriptionPortal();
      window.location.assign(url);
    } catch (err) {
      setSubscriptionError(err instanceof Error ? err.message : 'Failed to open billing portal');
    } finally {
      setIsOpeningPortal(false);
    }
  };

  if (isLoading) return <div aria-busy="true" aria-label="Loading team"><SkeletonRows count={4} height={64} /></div>;
  if (effectiveError) return <p className="team-panel__error" role="alert">{effectiveError}</p>;
  if (!team) return <p className="team-panel__empty">No team found. A team plan is required.</p>;

  const isTeamManager = !!userUuid && team?.managerUuid === userUuid;
  const configuredPlans = subscription?.plans.filter((plan) => plan.interval === billingInterval) ?? [];
  const teamPlans: SubscriptionPlan[] = configuredPlans.length > 0
    ? configuredPlans
    : PAID_TIERS.map((tier) => ({
        tier,
        interval: billingInterval,
        priceId: null,
        amount: null,
        currency: null,
        trialDays: subscription?.trialDays ?? 0,
      }));

  const tabs: { id: TeamTab; label: string }[] = [
    { id: 'members', label: 'Members' },
    { id: 'usage', label: 'Usage' },
    { id: 'stats', label: 'Stats' },
    ...(isManager ? [{ id: 'audit' as TeamTab, label: 'Audit' }, { id: 'settings' as TeamTab, label: 'Settings' }] : []),
  ];

  return (
    <div className="team-panel">
      <header className="team-panel__header">
        <h3 className="team-panel__title">{team.name ?? 'Team'}</h3>
        <div className="team-panel__header-actions">
          {activeTab === 'members' && (
            <Button variant="secondary" onClick={() => { setInviteError(null); setIsInviteOpen(true); }}>
              <IconUserPlus size={16} />
              Invite member
            </Button>
          )}
          {teams.length > 1 && (
            <Button variant="secondary" onClick={() => { setSwitchTeamId(activeTeamId ?? team.id); setIsSwitchTeamOpen(true); }}>
              <IconArrowsExchange size={16} />
              Switch team
            </Button>
          )}
          {teams.length >= TEAM_LIMIT ? (
            <Tooltip content="You can be a member of up to 3 teams">
              <Button variant="secondary" disabled>
                <IconPlus size={16} />
                New team
              </Button>
            </Tooltip>
          ) : (
            <Button variant="secondary" onClick={() => { setCreateError(null); setIsCreateOpen(true); }}>
              <IconPlus size={16} />
              New team
            </Button>
          )}
        </div>
      </header>

      {memberActionError && (
        <p className="team-panel__error" role="alert">{memberActionError}</p>
      )}

      <div className="ui-tabs" role="tablist" aria-label="Team sections" onKeyDown={handleTabsKeyDown}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            data-tab-id={tab.id}
            aria-selected={activeTab === tab.id}
            aria-controls={`${tabIdPrefix}-panel-${tab.id}`}
            id={`${tabIdPrefix}-tab-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            className={`ui-tab ${activeTab === tab.id ? 'ui-tab--active' : ''}`}
            onClick={() => selectTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        className="team-panel__tab-panel"
        role="tabpanel"
        id={`${tabIdPrefix}-panel-${activeTab}`}
        aria-labelledby={`${tabIdPrefix}-tab-${activeTab}`}
        tabIndex={0}
      >
      {activeTab === 'members' && (
        <>
          <section className="team-panel__section team-panel__section--plain">
            <h4 className="team-panel__section-title">Members</h4>
            <ul className="team-panel__list team-panel__list--plain">
              {members.map((m) => {
                const isPayingManager = team !== null && m.uuid === team.managerUuid;
                return (
                <li key={m.uuid} className="team-panel__member-row">
                  <div className="team-panel__member-info">
                    <span className="team-panel__member-name">{m.username}</span>
                    <span className="team-panel__member-role">{isPayingManager ? 'Team Manager' : m.role}</span>
                  </div>
                  {!isPayingManager && isTeamManager && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setMemberActionError(null);
                      setEditingMember(m);
                      setEditRole(m.role);
                    }}
                  >
                    <IconEdit size={16} />
                    Edit
                  </Button>
                  )}
                </li>
                );
              })}
            </ul>
          </section>

          {invites.length > 0 && (
            <section className="team-panel__section">
              <h4 className="team-panel__section-title">Pending invites</h4>
              <ul className="team-panel__list team-panel__list--plain">
                {invites.map((invite) => {
                  const expiresAt = toDate(invite.expiresAt);
                  const expiresSoon = expiresAt.getTime() - now <= 24 * 60 * 60 * 1000;
                  return (
                    <li key={invite.id} className="team-panel__member-row">
                      <div className="team-panel__member-info">
                        <span className="team-panel__member-name">{invite.email}</span>
                        <span className="team-panel__member-role">{invite.role}</span>
                        <span className="team-panel__invite-meta">
                          Created {formatDisplayDate(invite.createdAt)} · Expires {formatDisplayDate(expiresAt)}
                        </span>
                        {expiresSoon && (
                          <span className="team-panel__invite-expiring">
                            {expiresAt.getTime() <= now ? 'Expired' : 'Expiring soon'}
                          </span>
                        )}
                        {copyInviteError?.id === invite.id && (
                          <span className="team-panel__invite-copy-error" role="alert">{copyInviteError.message}</span>
                        )}
                        {copiedInviteId === invite.id && (
                          <span className="sr-only" role="status">Invite link copied.</span>
                        )}
                      </div>
                      <div className="team-panel__member-actions">
                        <Button variant="secondary" onClick={() => void handleCopyInviteLink(invite)}>
                          <IconCopy size={16} />
                          {copiedInviteId === invite.id ? 'Copied' : 'Copy invite link'}
                        </Button>
                        {isManager && (
                          <Button
                            variant="secondary"
                            onClick={() => setConfirmation({
                              title: 'Revoke invite?',
                              message: `Revoke the invite for ${invite.email ?? invite.role}? They will no longer be able to join with this link.`,
                              action: () => void handleRevokeInvite(invite.id),
                            })}
                          >
                            Revoke
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {activeTab === 'usage' && (
        <div className="team-panel__usage-list">
          {(() => {
            const seats = Math.max(1, members.length);
            const features = getPlanFeatures(team.tier, seats);
            const items = [
              {
                icon: <IconCoin size={20} />,
                label: 'Monthly credits',
                value: usageCreditsValue ? `${usageCreditsValue.monthlyUsed.toLocaleString()} / ${usageCreditsValue.monthlyAllowance.toLocaleString()}` : '—',
                used: usageCreditsValue ? usageCreditsValue.monthlyUsed : 0,
                max: usageCreditsValue ? usageCreditsValue.monthlyAllowance || 1 : 1,
              },
              {
                icon: <IconCoin size={20} />,
                label: 'Additional credits',
                value: usageCreditsValue ? `${usageCreditsValue.additional.toLocaleString()} / ${usageCreditsValue.additionalLimit.toLocaleString()}` : '—',
                used: usageCreditsValue ? usageCreditsValue.additional : 0,
                max: usageCreditsValue ? usageCreditsValue.additionalLimit || 1 : 1,
              },
              {
                icon: <IconDeviceDesktop size={20} />,
                label: 'Devices',
                value: `${usageDevices.count} / ${features.maxDevices}`,
                used: usageDevicesValue.count,
                max: features.maxDevices,
              },
              {
                icon: <IconMapPin size={20} />,
                label: 'Locations',
                value: `${usageLocationsValue} / ${features.maxLocations}`,
                used: usageLocationsValue,
                max: features.maxLocations,
              },
              {
                icon: <IconDatabase size={20} />,
                label: 'Data points',
                value: `${usageDevicesValue.dataPoints.toLocaleString()} / ${features.sharedMaxDataPointsPerUser.toLocaleString()}`,
                used: usageDevicesValue.dataPoints,
                max: features.sharedMaxDataPointsPerUser,
              },
            ];
            return items.map((item) => (
              <div key={item.label} className="team-panel__usage-row-modern">
                <div className="team-panel__usage-row-modern__top">
                  <div className="team-panel__usage-row-modern__left">
                    <span className="team-panel__usage-row-modern__icon">{item.icon}</span>
                    <span className="team-panel__usage-row-modern__label">{item.label}</span>
                  </div>
                  <span className="team-panel__usage-row-modern__value">{item.value}</span>
                </div>
                <ProgressBar value={item.used} max={item.max} />
              </div>
            ));
          })()}
        </div>
      )}

      {activeTab === 'stats' && (
        <TeamStatsPanel />
      )}

      {activeTab === 'audit' && isManager && (
        <TeamAuditPanel />
      )}

      {activeTab === 'settings' && isManager && (
        <>
          <section className="team-panel__section">
            <div className="team-panel__section-head">
              <h4 className="team-panel__section-title">Team name</h4>
              <p className="team-panel__section-desc">Display name shown to all team members</p>
            </div>
            <div className="team-panel__name-form">
              <div className="team-panel__name-row">
                <div className="team-panel__name-input">
                  <Input
                    aria-label="Team name"
                    value={teamName}
                    onChange={(e) => {
                      setTeamName(e.target.value);
                      if (nameError) setNameError(null);
                      if (nameSuccess) setNameSuccess(null);
                    }}
                    fullWidth
                  />
                </div>
                <Button
                  onClick={() => void handleSaveName()}
                  isLoading={isSavingName}
                  disabled={isSavingName || teamName.trim() === (team.name ?? '').trim()}
                >
                  Save
                </Button>
              </div>
              {nameError && <p className="team-panel__error" role="alert">{nameError}</p>}
              {nameSuccess && <p className="team-panel__success" role="status">{nameSuccess}</p>}
            </div>
          </section>

          <section className="team-panel__section team-panel__subscription">
            <div className="team-panel__subscription-head">
              <div>
                <h4 className="team-panel__section-title">Subscription</h4>
                <p className="team-panel__subscription-current">
                  Current plan: <strong>{PLAN_NAMES[team.tier]}</strong>
                  {subscription?.team.billingInterval && ` · ${subscription.team.billingInterval === 'year' ? 'Yearly' : 'Monthly'}`}
                  {subscription?.team.subscriptionStatus && ` · ${subscription.team.subscriptionStatus}`}
                </p>
              </div>
              <div className="team-panel__subscription-controls">
                <div className="team-panel__subscription-interval">
                  <Select
                    aria-label="Billing interval"
                    value={billingInterval}
                    onChange={(event) => setBillingInterval(event.target.value as BillingInterval)}
                    options={INTERVAL_OPTIONS}
                  />
                </div>
                {team.stripeCustomerId && (
                  <Button variant="secondary" onClick={() => void handlePortal()} isLoading={isOpeningPortal}>
                    <IconExternalLink size={16} />
                    Manage billing
                  </Button>
                )}
              </div>
            </div>

            {subscriptionError && <p className="team-panel__error" role="alert">{subscriptionError}</p>}
            {!subscription && !subscriptionError && (
              <div aria-busy="true" aria-label="Loading plans"><SkeletonCards count={2} height={180} /></div>
            )}

            <div className="team-panel__plans">
              {teamPlans.map((plan) => {
                const currentInterval = subscription?.team.billingInterval;
                const isSameTier = team.tier === plan.tier;
                const isCurrent = isSameTier && (!currentInterval || currentInterval === plan.interval);
                const isIntervalSwitch = isSameTier && Boolean(currentInterval) && currentInterval !== plan.interval;
                const features = getPlanFeatures(plan.tier);
                const actionLabel = isCurrent
                  ? 'Current plan'
                  : isIntervalSwitch
                    ? (plan.interval === 'year' ? 'Switch to yearly' : 'Switch to monthly')
                    : 'Choose plan';

                return (
                  <div
                    key={plan.tier}
                    className={`team-panel__plan ${isCurrent ? 'team-panel__plan--current' : ''}`}
                  >
                    <div className="team-panel__plan-head">
                      <div className="team-panel__plan-titleRow">
                        <span className="team-panel__plan-name">
                          {getBadgeIcon(plan.tier)}
                          <span>{PLAN_NAMES[plan.tier]}</span>
                        </span>
                        {isCurrent && <span className="team-panel__plan-badge">Current</span>}
                      </div>
                      <span className="team-panel__plan-price">
                        {formatPlanPrice(plan)}
                        {plan.amount != null && <span>/{plan.interval === 'year' ? 'yr' : 'mo'}</span>}
                      </span>
                    </div>
                    <ul className="team-panel__plan-features">
                      <li>
                        {features.extraUserAddonPriceAud != null
                          ? plan.interval === 'year' && features.extraUserAddonYearlyPriceAud != null
                            ? `${features.maxUsers} members (+A$${features.extraUserAddonYearlyPriceAud}/user/yr extra)`
                            : `${features.maxUsers} members (+A$${features.extraUserAddonPriceAud}/user/mo extra)`
                          : Number.isFinite(features.maxUsers)
                            ? `${features.maxUsers} ${features.maxUsers === 1 ? 'member' : 'members'}`
                            : 'Unlimited members'}
                      </li>
                      <li>{features.maxDevices.toLocaleString()} devices</li>
                      <li>{features.sharedMonthlyCreditsPerUser.toLocaleString()} credits / month</li>
                    </ul>
                    <Button
                      variant={isCurrent ? 'secondary' : 'primary'}
                      disabled={!subscription || isCurrent || checkoutTier !== null || !plan.priceId}
                      isLoading={checkoutTier === plan.tier}
                      onClick={() => void handleCheckout(plan.tier)}
                    >
                      {actionLabel}
                    </Button>
                  </div>
                );
              })}
            </div>

            <div className="team-panel__free-plan">
              <button
                type="button"
                className="team-panel__free-toggle"
                aria-expanded={showFreePlan}
                onClick={() => setShowFreePlan((value) => !value)}
              >
                <span>Free plan{team.tier === 'free' ? ' (Current)' : ''}</span>
                <span>{showFreePlan ? 'Hide' : 'Show'}</span>
              </button>
              {showFreePlan && (
                <div className="team-panel__free-content">
                  <span>1 member · 2 devices · 14 days data retention</span>
                  <Button
                    variant={team.tier === 'free' ? 'secondary' : 'primary'}
                    disabled={team.tier === 'free'}
                    onClick={() => void handleFreePlan()}
                  >
                    {team.tier === 'free' ? 'Current plan' : 'Downgrade to free'}
                  </Button>
                </div>
              )}
            </div>

            {subscription && subscription.trialDays > 0 && (
              <p className="team-panel__subscription-note">
                New subscriptions include a {subscription.trialDays}-day free trial
              </p>
            )}
          </section>

          <section className="team-panel__section team-panel__section--danger">
            <div className="team-panel__danger-row">
              <div className="team-panel__section-head">
                <h4 className="team-panel__section-title">Danger zone</h4>
                <p className="team-panel__section-desc">
                  Permanently delete {team.name ?? 'this team'} and remove all member access
                </p>
              </div>
              <Button
                variant="danger"
                onClick={() => setConfirmation({
                  title: 'Delete team?',
                  message: `Delete ${team.name ?? 'this team'}? This cannot be undone.`,
                  action: () => void handleDeleteTeam(),
                })}
              >
                Delete team
              </Button>
            </div>
          </section>
        </>
      )}

      {activeTab !== 'settings' && !isManager && (
        <section className="team-panel__leave">
          <Button variant="danger" onClick={() => setConfirmation({ title: 'Leave team?', message: `Leave ${team.name ?? 'this team'}?`, action: () => void handleLeaveTeam() })}>Leave team</Button>
        </section>
      )}
      </div>

      <Modal
        isOpen={isInviteOpen}
        onClose={() => setIsInviteOpen(false)}
        onConfirm={handleInvite}
        title="Invite a team member"
        confirmText="Send invite"
        cancelText="Close"
        confirmDisabled={!identifier.trim()}
      >
        <div className="team-panel__invite-form">
          <Input
            label="Username or email"
            placeholder="username or name@example.com"
            helperText="Existing account is added; new emails receive an invite"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            fullWidth
          />
          <Select
            label="Role"
            value={role}
            onChange={(e) => setRole(e.target.value as TeamRole)}
            options={ROLE_OPTIONS}
            fullWidth
          />
          {inviteError && <p className="team-panel__error" role="alert">{inviteError}</p>}
        </div>
      </Modal>

      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onConfirm={handleCreateTeam}
        title="Create a team"
        confirmText="Create team"
        cancelText="Cancel"
        confirmDisabled={isCreating}
      >
        <div className="team-panel__invite-form">
          <Input
            label="Team name"
            placeholder="My team"
            helperText={`New teams start on the free plan. You can join up to ${TEAM_LIMIT} teams.`}
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
            fullWidth
          />
          {createError && <p className="team-panel__error" role="alert">{createError}</p>}
        </div>
      </Modal>

      <Modal
        isOpen={isSwitchTeamOpen}
        onClose={() => setIsSwitchTeamOpen(false)}
        onConfirm={async () => {
          if (!switchTeamId) return false;
          setError(null);
          try {
            await api.teams.switchTeam(switchTeamId);
            setActiveTeamId(switchTeamId);
            await clearAccountQueryCache(queryClient);
            window.location.reload();
            return true;
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to switch team');
            return false;
          }
        }}
        title="Switch team"
        confirmText="Switch"
        cancelText="Cancel"
      >
        <div className="team-panel__invite-form">
          <Select
            label="Team"
            value={switchTeamId ?? team.id}
            onChange={(event) => setSwitchTeamId(event.target.value)}
            options={teams.map((item) => ({ value: item.id, label: item.name ?? 'Team' }))}
            fullWidth
          />
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={editingMember ? `Edit ${editingMember.username}` : 'Edit member'}
      >
        <div className="team-panel__invite-form">
          <Select
            label="Role"
            value={editRole}
            onChange={(e) => setEditRole(e.target.value as TeamRole)}
            options={ROLE_OPTIONS}
            fullWidth
          />
          <div className="team-panel__edit-actions">
            <Button
              variant="danger"
              onClick={() => {
                const member = editingMember;
                if (!member) return;
                setEditingMember(null);
                setConfirmation({
                  title: 'Remove member?',
                  message: `Remove ${member.username} from ${team.name ?? 'this team'}? They will lose team access immediately.`,
                  action: () => void removeMember(member),
                });
              }}
            >
              Remove from team
            </Button>
            <Button onClick={() => void handleEditSave()}>Save</Button>
          </div>
          {memberActionError && <p className="team-panel__error" role="alert">{memberActionError}</p>}
        </div>
      </Modal>
      <Modal
        isOpen={confirmation !== null}
        onClose={() => setConfirmation(null)}
        onConfirm={() => {
          const action = confirmation?.action;
          setConfirmation(null);
          action?.();
        }}
        title={confirmation?.title}
        confirmText="Continue"
        cancelText="Cancel"
        isDangerous
      >
        <p>{confirmation?.message}</p>
      </Modal>
    </div>
  );
}
