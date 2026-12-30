import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import {
  IconArchive,
  IconArrowDown,
  IconArrowUp,
  IconChevronLeft,
  IconChevronRight,
  IconEdit,
  IconFlame,
  IconHistory,
  IconLayersSubtract,
  IconLock,
  IconPlayerPlay,
  IconPlus,
  IconRestore,
  IconShieldCheck,
  IconTrash,
} from '@tabler/icons-react';
import {
  BASE_POLICY_ID,
  DESCENDING_PLAN_TIERS,
  EMAIL_CODE_LENGTH,
  type FeatureFlagDefinition,
  type FeatureFlagKey,
  type FeatureFlagPolicy,
  type FeatureFlagSimulationInput,
  type FeatureFlagSimulationResult,
  type FeatureFlagStepUpPayload,
  type FeatureFlagValue,
  type PartialFeatureFlagValues,
  type PlanTier,
  type RolloutStrategy,
  type RolloutStrategyMetadata,
  type RolloutStrategyType,
  type StaffFeatureFlagsPayload,
  type UserRole,
  type ValueRolloutMode,
} from '@common';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query/keys';
import { useToast } from '../../context';
import { browserSupportsPasskeys } from '../../lib/passkeys';
import { Button, CodeInput, ConfirmDialog, Modal } from '../common';
import './FeatureFlagsPanel.css';

type TabId = 'stack' | 'base' | 'archived' | 'simulator' | 'audit';

type PendingStepUpAction = {
  title: string;
  summary: string;
  danger?: boolean;
  execute: (stepUp: FeatureFlagStepUpPayload) => Promise<void>;
};

const ALL_TIERS: PlanTier[] = ['free', 'plus', 'pro', 'business'];
const ALL_SUB_STATUSES = ['free', 'trialing', 'active', 'past_due', 'canceled', 'unpaid'] as const;

function formatStrategySummary(strategy: RolloutStrategy, strategies: readonly RolloutStrategyMetadata[]): string {
  const meta = strategies.find((s) => s.type === strategy.type);
  const label = meta?.title ?? strategy.type;
  switch (strategy.type) {
    case 'instant':
      return label;
    case 'scheduled':
      return `${label} (${strategy.startsAt.slice(0, 16)}${strategy.endsAt ? ` → ${strategy.endsAt.slice(0, 16)}` : ''})`;
    case 'descending_value':
    case 'ascending_value': {
      const cfg = strategy.config;
      if (cfg.mode === 'manual') return `${label} · manual stage ${cfg.currentStage ?? 1}/4`;
      if (cfg.mode === 'auto_step') return `${label} · auto every ${cfg.stepDurationHours ?? 24}h`;
      return `${label} · tier schedule`;
    }
    case 'percentage':
      return `${label} · ${strategy.targetPercent}%`;
    case 'tier_filter':
      return `${label} · ${strategy.mode}: ${strategy.tiers.join(', ') || 'none'}`;
    case 'team_list':
      return `${label} · ${strategy.mode}: ${strategy.teamIds.length} team(s)`;
    case 'user_list':
      return `${label} · ${strategy.mode}: ${strategy.userUuids.length} user(s)`;
    case 'role_filter':
      return `${label} · ${strategy.roles.join(', ')}`;
    case 'seat_count':
      return `${label} · ${strategy.minSeats ?? 0}–${strategy.maxSeats ?? '∞'} seats`;
    case 'account_age':
      return `${label} · ${strategy.subject} ${strategy.minDays ?? 0}–${strategy.maxDays ?? '∞'}d`;
    case 'subscription_status':
      return `${label} · ${strategy.statuses.join(', ')}`;
    case 'credit_balance':
      return `${label} · ${strategy.minAvailable ?? 0}–${strategy.maxAvailable ?? '∞'}`;
    case 'composite':
      return `${label} · ${strategy.operator} (${strategy.rules.length} rules)`;
  }
}

function defaultStrategyForType(type: RolloutStrategyType): RolloutStrategy {
  switch (type) {
    case 'instant':
      return { type: 'instant' };
    case 'scheduled':
      return { type: 'scheduled', startsAt: new Date().toISOString() };
    case 'descending_value':
      return { type: 'descending_value', config: { mode: 'manual', currentStage: 1, withinTierPercent: 100 } };
    case 'ascending_value':
      return { type: 'ascending_value', config: { mode: 'manual', currentStage: 1, withinTierPercent: 100 } };
    case 'percentage':
      return { type: 'percentage', targetPercent: 10 };
    case 'tier_filter':
      return { type: 'tier_filter', tiers: ['business', 'pro'], mode: 'include' };
    case 'team_list':
      return { type: 'team_list', teamIds: [], mode: 'include' };
    case 'user_list':
      return { type: 'user_list', userUuids: [], mode: 'include' };
    case 'role_filter':
      return { type: 'role_filter', roles: ['staff'] };
    case 'seat_count':
      return { type: 'seat_count', minSeats: 1 };
    case 'account_age':
      return { type: 'account_age', subject: 'team', minDays: 0 };
    case 'subscription_status':
      return { type: 'subscription_status', statuses: ['active'] };
    case 'credit_balance':
      return { type: 'credit_balance', minAvailable: 0 };
    case 'composite':
      return { type: 'composite', operator: 'AND', rules: [{ type: 'instant' }] };
  }
}

function formatFlagValue(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return value.length > 36 ? `"${value.slice(0, 33)}…"` : `"${value}"`;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

function FlagValueControl({
  def,
  value,
  onChange,
}: {
  def: FeatureFlagDefinition;
  value: FeatureFlagValue;
  onChange: (next: FeatureFlagValue) => void;
}) {
  if (def.valueType === 'boolean') {
    const checked = Boolean(value);
    return (
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={def.title}
        className={`ff-switch${checked ? ' ff-switch--checked' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="ff-switch__thumb" />
      </button>
    );
  }
  if (def.valueType === 'number') {
    return (
      <input
        type="number"
        className="ff-input"
        value={typeof value === 'number' ? value : Number(def.seedDefault)}
        onChange={(e) => {
          const parsed = Number(e.target.value);
          if (Number.isFinite(parsed)) onChange(parsed);
        }}
      />
    );
  }
  if (def.valueType === 'enum' && def.constraints?.options) {
    return (
      <select
        className="ff-select"
        value={String(value)}
        onChange={(e) => onChange(e.target.value)}
      >
        {def.constraints.options.map((opt) => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
      </select>
    );
  }
  if (def.valueType === 'json') {
    return (
      <textarea
        className="ff-textarea"
        defaultValue={JSON.stringify(value, null, 2)}
        onBlur={(e) => {
          try {
            const parsed = JSON.parse(e.target.value) as FeatureFlagValue;
            onChange(parsed);
          } catch {
            // Keep previous valid value on invalid JSON blur
          }
        }}
      />
    );
  }
  return (
    <input
      type="text"
      className="ff-input"
      value={typeof value === 'string' ? value : String(value ?? '')}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function StrategyEditor({
  strategy,
  strategies,
  onChange,
}: {
  strategy: RolloutStrategy;
  strategies: readonly RolloutStrategyMetadata[];
  onChange: (next: RolloutStrategy) => void;
}) {
  const meta = strategies.find((s) => s.type === strategy.type);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="ff-field">
        <label>Rollout strategy</label>
        <select
          className="ff-select"
          value={strategy.type}
          onChange={(e) => onChange(defaultStrategyForType(e.target.value as RolloutStrategyType))}
        >
          {strategies.map((s) => (
            <option key={s.type} value={s.type}>
              {s.title}{s.supportsGlobalFlags ? ' (global-safe)' : ''}
            </option>
          ))}
        </select>
      </div>

      {meta && (
        <div className="ff-strategy-info">
          <div>{meta.description}</div>
          <div><strong>When to use:</strong> {meta.whenToUse}</div>
          <div><strong>Example:</strong> {meta.example}</div>
        </div>
      )}

      {strategy.type === 'scheduled' && (
        <div className="ff-form-grid">
          <div className="ff-field">
            <label>Starts at (ISO UTC)</label>
            <input
              type="text"
              className="ff-input"
              value={strategy.startsAt}
              onChange={(e) => onChange({ ...strategy, startsAt: e.target.value })}
            />
          </div>
          <div className="ff-field">
            <label>Ends at (optional ISO UTC)</label>
            <input
              type="text"
              className="ff-input"
              value={strategy.endsAt ?? ''}
              placeholder="Leave empty for no end"
              onChange={(e) => onChange({ ...strategy, endsAt: e.target.value.trim() || undefined })}
            />
          </div>
        </div>
      )}

      {(strategy.type === 'descending_value' || strategy.type === 'ascending_value') && (
        <div className="ff-form-grid">
          <div className="ff-field">
            <label>Rollout mode</label>
            <select
              className="ff-select"
              value={strategy.config.mode}
              onChange={(e) =>
                onChange({
                  ...strategy,
                  config: { ...strategy.config, mode: e.target.value as ValueRolloutMode },
                })
              }
            >
              <option value="manual">Manual stage stepping</option>
              <option value="auto_step">Automatic step interval</option>
              <option value="tier_schedule">Explicit tier schedule</option>
            </select>
          </div>
          {strategy.config.mode === 'manual' && (
            <div className="ff-field">
              <label>Current stage (1–4)</label>
              <input
                type="number"
                min={1}
                max={4}
                className="ff-input"
                value={strategy.config.currentStage ?? 1}
                onChange={(e) =>
                  onChange({
                    ...strategy,
                    config: { ...strategy.config, currentStage: Math.max(1, Math.min(4, Number(e.target.value) || 1)) },
                  })
                }
              />
            </div>
          )}
          {strategy.config.mode === 'auto_step' && (
            <>
              <div className="ff-field">
                <label>Started at (ISO UTC)</label>
                <input
                  type="text"
                  className="ff-input"
                  value={strategy.config.startedAt ?? new Date().toISOString()}
                  onChange={(e) => onChange({ ...strategy, config: { ...strategy.config, startedAt: e.target.value } })}
                />
              </div>
              <div className="ff-field">
                <label>Hours per tier</label>
                <input
                  type="number"
                  min={1}
                  className="ff-input"
                  value={strategy.config.stepDurationHours ?? 24}
                  onChange={(e) =>
                    onChange({ ...strategy, config: { ...strategy.config, stepDurationHours: Math.max(1, Number(e.target.value) || 24) } })
                  }
                />
              </div>
            </>
          )}
          <div className="ff-field">
            <label>Within-tier percent (0–100)</label>
            <input
              type="number"
              min={0}
              max={100}
              className="ff-input"
              value={strategy.config.withinTierPercent ?? 100}
              onChange={(e) =>
                onChange({ ...strategy, config: { ...strategy.config, withinTierPercent: Math.max(0, Math.min(100, Number(e.target.value))) } })
              }
            />
          </div>
          <div className="ff-field">
            <label>Stop at tier (optional)</label>
            <select
              className="ff-select"
              value={strategy.config.stopAtTier ?? ''}
              onChange={(e) =>
                onChange({ ...strategy, config: { ...strategy.config, stopAtTier: (e.target.value || undefined) as PlanTier | undefined } })
              }
            >
              <option value="">Roll out to all tiers</option>
              {DESCENDING_PLAN_TIERS.map((tier) => (
                <option key={tier} value={tier}>{tier}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {strategy.type === 'percentage' && (
        <div className="ff-form-grid">
          <div className="ff-field">
            <label>Target percent (0–100)</label>
            <input
              type="number"
              min={0}
              max={100}
              className="ff-input"
              value={strategy.targetPercent}
              onChange={(e) => onChange({ ...strategy, targetPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
            />
          </div>
          <div className="ff-field">
            <label>Hash seed (optional)</label>
            <input
              type="text"
              className="ff-input"
              value={strategy.hashSeed ?? ''}
              placeholder="Defaults to policy ID"
              onChange={(e) => onChange({ ...strategy, hashSeed: e.target.value.trim() || undefined })}
            />
          </div>
        </div>
      )}

      {strategy.type === 'tier_filter' && (
        <div className="ff-form-grid">
          <div className="ff-field">
            <label>Mode</label>
            <select
              className="ff-select"
              value={strategy.mode}
              onChange={(e) => onChange({ ...strategy, mode: e.target.value as 'include' | 'exclude' })}
            >
              <option value="include">Include selected tiers</option>
              <option value="exclude">Exclude selected tiers</option>
            </select>
          </div>
          <div className="ff-field">
            <label>Tiers</label>
            <div className="ff-tier-checks">
              {ALL_TIERS.map((tier) => (
                <label key={tier} className="ff-tier-check">
                  <input
                    type="checkbox"
                    checked={strategy.tiers.includes(tier)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...strategy.tiers, tier]
                        : strategy.tiers.filter((t) => t !== tier);
                      onChange({ ...strategy, tiers: next });
                    }}
                  />
                  {tier}
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {(strategy.type === 'team_list' || strategy.type === 'user_list') && (
        <div className="ff-form-grid">
          <div className="ff-field">
            <label>Mode</label>
            <select
              className="ff-select"
              value={strategy.mode}
              onChange={(e) => onChange({ ...strategy, mode: e.target.value as 'include' | 'exclude' })}
            >
              <option value="include">Include listed</option>
              <option value="exclude">Exclude listed</option>
            </select>
          </div>
          <div className="ff-field">
            <label>{strategy.type === 'team_list' ? 'Team IDs (comma-separated)' : 'User UUIDs (comma-separated)'}</label>
            <input
              type="text"
              className="ff-input"
              value={(strategy.type === 'team_list' ? strategy.teamIds : strategy.userUuids).join(', ')}
              onChange={(e) => {
                const items = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
                if (strategy.type === 'team_list') onChange({ ...strategy, teamIds: items });
                else onChange({ ...strategy, userUuids: items });
              }}
            />
          </div>
        </div>
      )}

      {strategy.type === 'role_filter' && (
        <div className="ff-tier-checks">
          {(['user', 'staff'] as UserRole[]).map((role) => (
            <label key={role} className="ff-tier-check">
              <input
                type="checkbox"
                checked={strategy.roles.includes(role)}
                onChange={(e) => {
                  const next = e.target.checked
                    ? [...strategy.roles, role]
                    : strategy.roles.filter((r) => r !== role);
                  onChange({ ...strategy, roles: next });
                }}
              />
              {role}
            </label>
          ))}
        </div>
      )}

      {strategy.type === 'seat_count' && (
        <div className="ff-form-grid">
          <div className="ff-field">
            <label>Min seats</label>
            <input
              type="number"
              className="ff-input"
              value={strategy.minSeats ?? ''}
              onChange={(e) => onChange({ ...strategy, minSeats: e.target.value === '' ? undefined : Number(e.target.value) })}
            />
          </div>
          <div className="ff-field">
            <label>Max seats</label>
            <input
              type="number"
              className="ff-input"
              value={strategy.maxSeats ?? ''}
              onChange={(e) => onChange({ ...strategy, maxSeats: e.target.value === '' ? undefined : Number(e.target.value) })}
            />
          </div>
        </div>
      )}

      {strategy.type === 'account_age' && (
        <div className="ff-form-grid">
          <div className="ff-field">
            <label>Subject</label>
            <select
              className="ff-select"
              value={strategy.subject}
              onChange={(e) => onChange({ ...strategy, subject: e.target.value as 'team' | 'user' })}
            >
              <option value="team">Team age</option>
              <option value="user">User age</option>
            </select>
          </div>
          <div className="ff-field">
            <label>Min days</label>
            <input
              type="number"
              className="ff-input"
              value={strategy.minDays ?? ''}
              onChange={(e) => onChange({ ...strategy, minDays: e.target.value === '' ? undefined : Number(e.target.value) })}
            />
          </div>
          <div className="ff-field">
            <label>Max days</label>
            <input
              type="number"
              className="ff-input"
              value={strategy.maxDays ?? ''}
              onChange={(e) => onChange({ ...strategy, maxDays: e.target.value === '' ? undefined : Number(e.target.value) })}
            />
          </div>
        </div>
      )}

      {strategy.type === 'subscription_status' && (
        <div className="ff-tier-checks">
          {ALL_SUB_STATUSES.map((status) => (
            <label key={status} className="ff-tier-check">
              <input
                type="checkbox"
                checked={strategy.statuses.includes(status)}
                onChange={(e) => {
                  const next = e.target.checked
                    ? [...strategy.statuses, status]
                    : strategy.statuses.filter((s) => s !== status);
                  onChange({ ...strategy, statuses: next });
                }}
              />
              {status}
            </label>
          ))}
        </div>
      )}

      {strategy.type === 'credit_balance' && (
        <div className="ff-form-grid">
          <div className="ff-field">
            <label>Min available credits</label>
            <input
              type="number"
              className="ff-input"
              value={strategy.minAvailable ?? ''}
              onChange={(e) => onChange({ ...strategy, minAvailable: e.target.value === '' ? undefined : Number(e.target.value) })}
            />
          </div>
          <div className="ff-field">
            <label>Max available credits</label>
            <input
              type="number"
              className="ff-input"
              value={strategy.maxAvailable ?? ''}
              onChange={(e) => onChange({ ...strategy, maxAvailable: e.target.value === '' ? undefined : Number(e.target.value) })}
            />
          </div>
        </div>
      )}

      {strategy.type === 'composite' && (
        <div className="ff-field">
          <label>Composite rules JSON ({strategy.operator})</label>
          <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
            <select
              className="ff-select"
              style={{ width: 120 }}
              value={strategy.operator}
              onChange={(e) => onChange({ ...strategy, operator: e.target.value as 'AND' | 'OR' })}
            >
              <option value="AND">AND</option>
              <option value="OR">OR</option>
            </select>
          </div>
          <textarea
            className="ff-textarea"
            defaultValue={JSON.stringify(strategy.rules, null, 2)}
            onBlur={(e) => {
              try {
                const parsed = JSON.parse(e.target.value) as RolloutStrategy[];
                if (Array.isArray(parsed)) onChange({ ...strategy, rules: parsed });
              } catch {
                // Keep prior valid JSON
              }
            }}
          />
        </div>
      )}
    </div>
  );
}

export function FeatureFlagsPanel() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<TabId>('stack');
  const [error, setError] = useState<string | null>(null);

  const flagsQuery = useQuery({
    queryKey: queryKeys.staffFeatureFlags(),
    queryFn: () => api.staff.flags.get(),
  });

  const [auditPage, setAuditPage] = useState(1);
  const auditQuery = useQuery({
    queryKey: [...queryKeys.staffFeatureFlags(), 'audit', auditPage],
    queryFn: () => api.staff.flags.audit({ page: auditPage, limit: 25 }),
    enabled: activeTab === 'audit',
  });

  // Base policy dirty edits
  const [baseDraft, setBaseDraft] = useState<PartialFeatureFlagValues>({});
  const [isSavingBase, setIsSavingBase] = useState(false);

  // Policy create/edit modal
  const [editingPolicy, setEditingPolicy] = useState<FeatureFlagPolicy | 'new' | null>(null);
  const [policyName, setPolicyName] = useState('');
  const [policyDescription, setPolicyDescription] = useState('');
  const [policyEnabled, setPolicyEnabled] = useState(true);
  const [policyStrategy, setPolicyStrategy] = useState<RolloutStrategy>({ type: 'instant' });
  const [policyChanges, setPolicyChanges] = useState<PartialFeatureFlagValues>({});
  const [addFlagKey, setAddFlagKey] = useState<FeatureFlagKey | ''>('');
  const [isSavingPolicy, setIsSavingPolicy] = useState(false);

  // Archive confirm
  const [archiveTarget, setArchiveTarget] = useState<FeatureFlagPolicy | null>(null);

  // Simulator
  const [simInput, setSimInput] = useState<FeatureFlagSimulationInput>({
    synthetic: { planTier: 'free', seatCount: 1, teamAgeDays: 30, userAgeDays: 30, subscriptionStatus: 'free', availableCredits: 100, userRole: 'user' },
  });
  const [simResult, setSimResult] = useState<FeatureFlagSimulationResult | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  // Step-up verification modal
  const [stepUpAction, setStepUpAction] = useState<PendingStepUpAction | null>(null);
  const [stepUpMethod, setStepUpMethod] = useState<'email' | 'passkey'>('email');
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpEmailSent, setStepUpEmailSent] = useState(false);
  const [stepUpError, setStepUpError] = useState<string | null>(null);
  const [isStepUpBusy, setIsStepUpBusy] = useState(false);

  const data = flagsQuery.data;

  const setStaffPayload = (next: StaffFeatureFlagsPayload) => {
    queryClient.setQueryData(queryKeys.staffFeatureFlags(), next);
    void queryClient.invalidateQueries({ queryKey: queryKeys.systemFlags() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.featureFlags() });
  };

  const registryByKey = useMemo(() => {
    const map = new Map<string, FeatureFlagDefinition>();
    for (const def of data?.registry ?? []) map.set(def.key, def);
    return map;
  }, [data?.registry]);

  const groupedRegistry = useMemo(() => {
    const groups = new Map<string, FeatureFlagDefinition[]>();
    for (const def of data?.registry ?? []) {
      const list = groups.get(def.category) ?? [];
      list.push(def);
      groups.set(def.category, list);
    }
    return Array.from(groups.entries());
  }, [data?.registry]);

  const openStepUp = (action: PendingStepUpAction) => {
    setStepUpAction(action);
    setStepUpError(null);
    setStepUpCode('');
    setStepUpEmailSent(false);
    setStepUpMethod(data?.hasPasskeys && browserSupportsPasskeys() ? 'passkey' : 'email');
  };

  const handleSendStepUpEmail = async () => {
    setIsStepUpBusy(true);
    setStepUpError(null);
    try {
      await api.staff.flags.sendEmailCode();
      setStepUpEmailSent(true);
      showToast('Verification code sent to your email.', 'success');
    } catch (err) {
      setStepUpError(err instanceof Error ? err.message : 'Failed to send code.');
    } finally {
      setIsStepUpBusy(false);
    }
  };

  const handleVerifyStepUpEmail = async () => {
    if (!stepUpAction || stepUpCode.length !== EMAIL_CODE_LENGTH) return;
    setIsStepUpBusy(true);
    setStepUpError(null);
    try {
      await stepUpAction.execute({ verificationMethod: 'email', code: stepUpCode });
      setStepUpAction(null);
    } catch (err) {
      setStepUpError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setIsStepUpBusy(false);
    }
  };

  const handleVerifyStepUpPasskey = async () => {
    if (!stepUpAction) return;
    setIsStepUpBusy(true);
    setStepUpError(null);
    try {
      const { challengeId, options } = await api.staff.flags.passkeyOptions();
      const response = await startAuthentication({ optionsJSON: options as PublicKeyCredentialRequestOptionsJSON });
      await stepUpAction.execute({ verificationMethod: 'passkey', challengeId, response });
      setStepUpAction(null);
    } catch (err) {
      setStepUpError(err instanceof Error ? err.message : 'Passkey verification failed.');
    } finally {
      setIsStepUpBusy(false);
    }
  };

  const openCreatePolicy = () => {
    setEditingPolicy('new');
    setPolicyName('');
    setPolicyDescription('');
    setPolicyEnabled(true);
    setPolicyStrategy({ type: 'instant' });
    setPolicyChanges({});
    setAddFlagKey('');
    setError(null);
  };

  const openEditPolicy = (policy: FeatureFlagPolicy) => {
    setEditingPolicy(policy);
    setPolicyName(policy.name);
    setPolicyDescription(policy.description ?? '');
    setPolicyEnabled(policy.enabled);
    setPolicyStrategy(structuredClone(policy.strategy));
    setPolicyChanges(structuredClone(policy.changes));
    setAddFlagKey('');
    setError(null);
  };

  const policyTouchesStepUpFlag = (changes: PartialFeatureFlagValues) =>
    Object.keys(changes).some((k) => registryByKey.get(k as FeatureFlagKey)?.requiresStepUp);

  const handleSavePolicy = async () => {
    if (!policyName.trim()) {
      setError('Policy name is required.');
      return;
    }
    if (Object.keys(policyChanges).length === 0) {
      setError('Add at least one flag change to the policy.');
      return;
    }
    const isNew = editingPolicy === 'new';
    const needsStepUp = policyEnabled && (
      policyTouchesStepUpFlag(policyChanges)
      || (editingPolicy !== 'new' && editingPolicy !== null && policyTouchesStepUpFlag(editingPolicy.changes))
    );

    const run = async (stepUp: FeatureFlagStepUpPayload = {}) => {
      setIsSavingPolicy(true);
      setError(null);
      try {
        const payload = isNew
          ? await api.staff.flags.createPolicy({
              name: policyName.trim(),
              description: policyDescription.trim() || undefined,
              enabled: policyEnabled,
              changes: policyChanges,
              strategy: policyStrategy,
              ...stepUp,
            })
          : await api.staff.flags.updatePolicy((editingPolicy as FeatureFlagPolicy).id, {
              name: policyName.trim(),
              description: policyDescription.trim() || undefined,
              enabled: policyEnabled,
              changes: policyChanges,
              strategy: policyStrategy,
              expectedVersion: (editingPolicy as FeatureFlagPolicy).version,
              ...stepUp,
            });
        setStaffPayload(payload);
        setEditingPolicy(null);
        showToast(isNew ? 'Policy created.' : 'Policy updated.', 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save policy.';
        if (msg.toLowerCase().includes('verification')) throw err;
        setError(msg);
      } finally {
        setIsSavingPolicy(false);
      }
    };

    if (needsStepUp) {
      openStepUp({
        title: isNew ? 'Verify sensitive policy creation' : 'Verify sensitive policy update',
        summary: `This policy modifies one or more sensitive flags that require staff verification.`,
        danger: true,
        execute: run,
      });
    } else {
      await run();
    }
  };

  const handleToggleEnabled = async (policy: FeatureFlagPolicy) => {
    const nextEnabled = !policy.enabled;
    const run = async (stepUp: FeatureFlagStepUpPayload = {}) => {
      const payload = await api.staff.flags.updatePolicy(policy.id, {
        enabled: nextEnabled,
        expectedVersion: policy.version,
        ...stepUp,
      });
      setStaffPayload(payload);
      showToast(nextEnabled ? `Enabled "${policy.name}".` : `Disabled "${policy.name}".`, 'success');
    };
    if (policyTouchesStepUpFlag(policy.changes)) {
      openStepUp({
        title: nextEnabled ? 'Enable sensitive policy?' : 'Disable sensitive policy?',
        summary: `Confirm ${nextEnabled ? 'enabling' : 'disabling'} "${policy.name}".`,
        danger: true,
        execute: run,
      });
    } else {
      try {
        await run();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to toggle policy.');
      }
    }
  };

  const handleMovePolicy = async (indexFromTop: number, direction: 'up' | 'down') => {
    if (!data) return;
    // data.policies is ordered lowest -> highest; UI shows highest -> lowest
    const desc = [...data.policies].reverse();
    const target = direction === 'up' ? indexFromTop - 1 : indexFromTop + 1;
    if (target < 0 || target >= desc.length) return;
    const copy = [...desc];
    const [moved] = copy.splice(indexFromTop, 1);
    copy.splice(target, 0, moved!);
    const orderedPolicyIds = copy.reverse().map((p) => p.id);

    const run = async (stepUp: FeatureFlagStepUpPayload = {}) => {
      const payload = await api.staff.flags.reorder({
        orderedPolicyIds,
        expectedStackVersion: data.state.stackVersion,
        ...stepUp,
      });
      setStaffPayload(payload);
      showToast('Layer order updated.', 'success');
    };
    const touchesSensitive = moved!.enabled && policyTouchesStepUpFlag(moved!.changes);
    if (touchesSensitive) {
      openStepUp({
        title: 'Confirm reordering sensitive layer',
        summary: `Moving "${moved!.name}" changes precedence for sensitive feature flags.`,
        execute: run,
      });
    } else {
      try {
        await run();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to reorder policies.');
      }
    }
  };

  const handleAdvance = async (policy: FeatureFlagPolicy, direction: 'forward' | 'back') => {
    try {
      const payload = await api.staff.flags.advancePolicy(policy.id, { direction });
      setStaffPayload(payload);
      showToast(`Rollout stage updated for "${policy.name}".`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to advance rollout stage.');
    }
  };

  const handleSetOverride = (layerId: string | null, label: string) => {
    openStepUp({
      title: layerId ? `Enable override on "${label}"?` : 'Disable active override?',
      summary: layerId
        ? `This immediately bypasses all other layers and rollout strategies so "${label}" rules over everyone until disabled.`
        : 'Normal policy layer evaluation and rollout strategies will resume immediately.',
      danger: true,
      execute: async (stepUp) => {
        const payload = await api.staff.flags.setOverride({ layerId, ...stepUp });
        setStaffPayload(payload);
        showToast(layerId ? `Override enabled on "${label}".` : 'Override disabled.', 'success');
      },
    });
  };

  const handleSaveBase = async () => {
    if (!data || Object.keys(baseDraft).length === 0) return;
    const touchesSensitive = policyTouchesStepUpFlag(baseDraft);
    const run = async (stepUp: FeatureFlagStepUpPayload = {}) => {
      setIsSavingBase(true);
      setError(null);
      try {
        const payload = await api.staff.flags.updateBase({
          values: baseDraft,
          expectedVersion: data.basePolicy.version,
          ...stepUp,
        });
        setStaffPayload(payload);
        setBaseDraft({});
        showToast('Base policy defaults saved.', 'success');
      } finally {
        setIsSavingBase(false);
      }
    };
    if (touchesSensitive) {
      openStepUp({
        title: 'Verify base policy changes',
        summary: 'One or more changed base defaults require staff verification.',
        danger: true,
        execute: run,
      });
    } else {
      try {
        await run();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save base policy.');
      }
    }
  };

  const handleRunSimulation = async () => {
    setIsSimulating(true);
    setError(null);
    try {
      const result = await api.staff.flags.simulate(simInput);
      setSimResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setIsSimulating(false);
    }
  };

  if (flagsQuery.isLoading) {
    return <div className="ff-empty">Loading feature flags…</div>;
  }

  if (flagsQuery.isError || !data) {
    return (
      <div className="ff-error">
        {flagsQuery.error instanceof Error ? flagsQuery.error.message : 'Could not load feature flags.'}
      </div>
    );
  }

  const policiesTopDown = [...data.policies].reverse();
  const activeOverrideId = data.state.overrideLayerId;
  const activeOverrideName = activeOverrideId === BASE_POLICY_ID
    ? 'Base Policy'
    : data.policies.find((p) => p.id === activeOverrideId)?.name ?? activeOverrideId;

  const baseDirtyCount = Object.keys(baseDraft).length;

  return (
    <div className="ff-panel">
      {activeOverrideId && (
        <div className="ff-override-banner" role="alert">
          <div className="ff-override-banner__info">
            <span className="ff-override-banner__title">
              <IconFlame size={16} strokeWidth={2} />
              Override active: {activeOverrideName}
            </span>
            <span>
              All other layers and rollout strategies are bypassed.
              {data.state.overrideActivatedByUsername ? ` Activated by ${data.state.overrideActivatedByUsername}.` : ''}
            </span>
          </div>
          <Button variant="secondary" onClick={() => handleSetOverride(null, '')}>
            Disable override
          </Button>
        </div>
      )}

      {error && <div className="ff-error" role="alert">{error}</div>}

      <div className="ff-toolbar">
        <div className="ff-tabs" role="tablist" aria-label="Feature flags views">
          <button type="button" role="tab" aria-selected={activeTab === 'stack'} className={`ff-tab${activeTab === 'stack' ? ' is-active' : ''}`} onClick={() => setActiveTab('stack')}>
            <IconLayersSubtract size={15} /> Stack <span className="ff-tab__count">{data.policies.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={activeTab === 'base'} className={`ff-tab${activeTab === 'base' ? ' is-active' : ''}`} onClick={() => setActiveTab('base')}>
            <IconShieldCheck size={15} /> Base Policy
          </button>
          <button type="button" role="tab" aria-selected={activeTab === 'archived'} className={`ff-tab${activeTab === 'archived' ? ' is-active' : ''}`} onClick={() => setActiveTab('archived')}>
            <IconArchive size={15} /> Archived <span className="ff-tab__count">{data.archivedPolicies.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={activeTab === 'simulator'} className={`ff-tab${activeTab === 'simulator' ? ' is-active' : ''}`} onClick={() => setActiveTab('simulator')}>
            <IconPlayerPlay size={15} /> Simulator
          </button>
          <button type="button" role="tab" aria-selected={activeTab === 'audit'} className={`ff-tab${activeTab === 'audit' ? ' is-active' : ''}`} onClick={() => setActiveTab('audit')}>
            <IconHistory size={15} /> Audit
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className="ff-badge">Stack v{data.state.stackVersion}</span>
          {activeTab === 'stack' && (
            <Button variant="primary" onClick={openCreatePolicy}>
              <IconPlus size={15} /> New policy
            </Button>
          )}
          {activeTab === 'base' && baseDirtyCount > 0 && (
            <>
              <Button variant="secondary" onClick={() => setBaseDraft({})}>Discard</Button>
              <Button variant="primary" isLoading={isSavingBase} onClick={() => void handleSaveBase()}>
                Save {baseDirtyCount} change{baseDirtyCount === 1 ? '' : 's'}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* ===================== STACK TAB ===================== */}
      {activeTab === 'stack' && (
        <div className="ff-stack">
          {policiesTopDown.length === 0 ? (
            <div className="ff-empty">
              No overlay policies yet. Every user and team receives the Base Policy defaults.
            </div>
          ) : (
            policiesTopDown.map((policy, idx) => {
              const isOverride = activeOverrideId === policy.id;
              const isManual = (policy.strategy.type === 'descending_value' || policy.strategy.type === 'ascending_value')
                && policy.strategy.config.mode === 'manual';
              return (
                <div
                  key={policy.id}
                  className={`ff-layer${!policy.enabled ? ' ff-layer--disabled' : ''}${isOverride ? ' ff-layer--override' : ''}`}
                >
                  <div className="ff-layer__head">
                    <div>
                      <div className="ff-layer__title-row">
                        <span className="ff-layer__rank">#{policiesTopDown.length - idx}</span>
                        <span className="ff-layer__name">{policy.name}</span>
                        {!policy.enabled && <span className="ff-badge">Disabled</span>}
                        {isOverride && <span className="ff-badge ff-badge--danger"><IconFlame size={12} /> Override</span>}
                      </div>
                      {policy.description && <p className="ff-layer__desc">{policy.description}</p>}
                    </div>

                    <div className="ff-layer__actions">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={policy.enabled}
                        aria-label={`${policy.enabled ? 'Disable' : 'Enable'} ${policy.name}`}
                        className={`ff-switch${policy.enabled ? ' ff-switch--checked' : ''}`}
                        onClick={() => void handleToggleEnabled(policy)}
                      >
                        <span className="ff-switch__thumb" />
                      </button>
                      <button type="button" className="ff-icon-btn" disabled={idx === 0} aria-label="Move up (higher priority)" onClick={() => void handleMovePolicy(idx, 'up')}>
                        <IconArrowUp size={15} />
                      </button>
                      <button type="button" className="ff-icon-btn" disabled={idx === policiesTopDown.length - 1} aria-label="Move down (lower priority)" onClick={() => void handleMovePolicy(idx, 'down')}>
                        <IconArrowDown size={15} />
                      </button>
                      <Button
                        variant={isOverride ? 'primary' : 'secondary'}
                        onClick={() => handleSetOverride(isOverride ? null : policy.id, policy.name)}
                      >
                        <IconFlame size={14} /> {isOverride ? 'Overriding' : 'Override'}
                      </Button>
                      <button type="button" className="ff-icon-btn" aria-label={`Edit ${policy.name}`} onClick={() => openEditPolicy(policy)}>
                        <IconEdit size={15} />
                      </button>
                      <button type="button" className="ff-icon-btn" aria-label={`Archive ${policy.name}`} onClick={() => setArchiveTarget(policy)}>
                        <IconArchive size={15} />
                      </button>
                    </div>
                  </div>

                  <div className="ff-layer__meta">
                    <span className="ff-badge ff-badge--accent">
                      {formatStrategySummary(policy.strategy, data.strategies)}
                    </span>
                    {isManual && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <button type="button" className="ff-icon-btn" aria-label="Previous rollout stage" onClick={() => void handleAdvance(policy, 'back')}>
                          <IconChevronLeft size={14} />
                        </button>
                        <button type="button" className="ff-icon-btn" aria-label="Advance rollout stage" onClick={() => void handleAdvance(policy, 'forward')}>
                          <IconChevronRight size={14} />
                        </button>
                      </span>
                    )}
                    <span>Updated by {policy.updatedByUsername}</span>
                  </div>

                  <div className="ff-chips">
                    {Object.entries(policy.changes).map(([k, v]) => (
                      <span key={k} className="ff-chip">{k} = {formatFlagValue(v)}</span>
                    ))}
                  </div>
                </div>
              );
            })
          )}

          {/* Base Policy anchor card at bottom of stack */}
          <div className={`ff-layer ff-layer--base${activeOverrideId === BASE_POLICY_ID ? ' ff-layer--override' : ''}`}>
            <div className="ff-layer__head">
              <div>
                <div className="ff-layer__title-row">
                  <span className="ff-layer__rank">BASE</span>
                  <span className="ff-layer__name">Base Policy (defaults for all flags)</span>
                  {activeOverrideId === BASE_POLICY_ID && <span className="ff-badge ff-badge--danger"><IconFlame size={12} /> Override</span>}
                </div>
                <p className="ff-layer__desc">Always enabled and cannot be deleted. Applies instantaneously beneath all overlays.</p>
              </div>
              <div className="ff-layer__actions">
                <Button
                  variant={activeOverrideId === BASE_POLICY_ID ? 'primary' : 'secondary'}
                  onClick={() => handleSetOverride(activeOverrideId === BASE_POLICY_ID ? null : BASE_POLICY_ID, 'Base Policy')}
                >
                  <IconFlame size={14} /> {activeOverrideId === BASE_POLICY_ID ? 'Overriding' : 'Override'}
                </Button>
                <Button variant="secondary" onClick={() => setActiveTab('base')}>
                  <IconEdit size={14} /> Edit defaults
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================== BASE POLICY TAB ===================== */}
      {activeTab === 'base' && (
        <div className="ff-stack">
          {groupedRegistry.map(([category, defs]) => (
            <div key={category} className="ff-category">
              <div className="ff-category__header">{category}</div>
              {defs.map((def) => {
                const isDirty = def.key in baseDraft;
                const draftMap = baseDraft as Record<string, FeatureFlagValue>;
                const baseMap = data.basePolicy.values as Record<string, FeatureFlagValue>;
                const currentVal = (isDirty ? draftMap[def.key] : baseMap[def.key]) as FeatureFlagValue;
                return (
                  <div key={def.key} className="ff-flag-row">
                    <div className="ff-flag-row__info">
                      <div className="ff-flag-row__label">
                        {def.title}
                        {def.requiresStepUp && <span className="ff-badge ff-badge--danger"><IconLock size={11} /> Step-up</span>}
                        {def.scope === 'global' && <span className="ff-badge">Global</span>}
                        {isDirty && <span className="ff-badge ff-badge--accent">Modified</span>}
                      </div>
                      <div className="ff-flag-row__key">{def.key}</div>
                      <div className="ff-flag-row__desc">{def.description}</div>
                    </div>
                    <div className="ff-flag-row__control">
                      <FlagValueControl
                        def={def}
                        value={currentVal}
                        onChange={(next) => setBaseDraft((prev) => ({ ...prev, [def.key]: next }))}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* ===================== ARCHIVED TAB ===================== */}
      {activeTab === 'archived' && (
        <div className="ff-stack">
          {data.archivedPolicies.length === 0 ? (
            <div className="ff-empty">No archived policies.</div>
          ) : (
            data.archivedPolicies.map((policy) => (
              <div key={policy.id} className="ff-layer ff-layer--disabled">
                <div className="ff-layer__head">
                  <div>
                    <div className="ff-layer__title-row">
                      <span className="ff-layer__name">{policy.name}</span>
                      <span className="ff-badge">Archived</span>
                    </div>
                    {policy.description && <p className="ff-layer__desc">{policy.description}</p>}
                  </div>
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      try {
                        const payload = await api.staff.flags.restorePolicy(policy.id);
                        setStaffPayload(payload);
                        showToast(`Restored "${policy.name}".`, 'success');
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Failed to restore policy.');
                      }
                    }}
                  >
                    <IconRestore size={14} /> Restore
                  </Button>
                </div>
                <div className="ff-chips">
                  {Object.entries(policy.changes).map(([k, v]) => (
                    <span key={k} className="ff-chip">{k} = {formatFlagValue(v)}</span>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ===================== SIMULATOR TAB ===================== */}
      {activeTab === 'simulator' && (
        <div className="ff-stack">
          <div className="ff-layer">
            <div className="ff-form-grid">
              <div className="ff-field">
                <label>Team ID (optional, overrides synthetic)</label>
                <input
                  type="text"
                  className="ff-input"
                  value={simInput.teamId ?? ''}
                  onChange={(e) => setSimInput((p) => ({ ...p, teamId: e.target.value.trim() || undefined }))}
                />
              </div>
              <div className="ff-field">
                <label>User UUID (optional)</label>
                <input
                  type="text"
                  className="ff-input"
                  value={simInput.userUuid ?? ''}
                  onChange={(e) => setSimInput((p) => ({ ...p, userUuid: e.target.value.trim() || undefined }))}
                />
              </div>
              <div className="ff-field">
                <label>Plan tier (synthetic)</label>
                <select
                  className="ff-select"
                  value={simInput.synthetic?.planTier ?? 'free'}
                  onChange={(e) => setSimInput((p) => ({ ...p, synthetic: { ...p.synthetic, planTier: e.target.value as PlanTier } }))}
                >
                  {ALL_TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div className="ff-field">
                <label>Role (synthetic)</label>
                <select
                  className="ff-select"
                  value={simInput.synthetic?.userRole ?? 'user'}
                  onChange={(e) => setSimInput((p) => ({ ...p, synthetic: { ...p.synthetic, userRole: e.target.value as UserRole } }))}
                >
                  <option value="user">user</option>
                  <option value="staff">staff</option>
                </select>
              </div>
              <div className="ff-field">
                <label>Seat count</label>
                <input
                  type="number"
                  className="ff-input"
                  value={simInput.synthetic?.seatCount ?? 1}
                  onChange={(e) => setSimInput((p) => ({ ...p, synthetic: { ...p.synthetic, seatCount: Number(e.target.value) || 0 } }))}
                />
              </div>
              <div className="ff-field">
                <label>Team age (days)</label>
                <input
                  type="number"
                  className="ff-input"
                  value={simInput.synthetic?.teamAgeDays ?? 30}
                  onChange={(e) => setSimInput((p) => ({ ...p, synthetic: { ...p.synthetic, teamAgeDays: Number(e.target.value) || 0 } }))}
                />
              </div>
              <div className="ff-field">
                <label>Available credits</label>
                <input
                  type="number"
                  className="ff-input"
                  value={simInput.synthetic?.availableCredits ?? 100}
                  onChange={(e) => setSimInput((p) => ({ ...p, synthetic: { ...p.synthetic, availableCredits: Number(e.target.value) || 0 } }))}
                />
              </div>
              <div className="ff-field">
                <label>Evaluate at (ISO UTC, optional)</label>
                <input
                  type="text"
                  className="ff-input"
                  placeholder="Now"
                  value={simInput.at ?? ''}
                  onChange={(e) => setSimInput((p) => ({ ...p, at: e.target.value.trim() || undefined }))}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button variant="primary" isLoading={isSimulating} onClick={() => void handleRunSimulation()}>
                <IconPlayerPlay size={15} /> Run simulation
              </Button>
            </div>
          </div>

          {simResult && (
            <div className="ff-table-wrap">
              <table className="ff-table">
                <thead>
                  <tr>
                    <th>Flag</th>
                    <th>Resolved value</th>
                    <th>Winning layer</th>
                  </tr>
                </thead>
                <tbody>
                  {data.registry.map((def) => {
                    const source = (simResult.sources as Record<string, string>)[def.key] ?? BASE_POLICY_ID;
                    const resolvedValue = (simResult.flags as Record<string, FeatureFlagValue>)[def.key];
                    const policyName = source === BASE_POLICY_ID
                      ? 'Base Policy'
                      : data.policies.find((p) => p.id === source)?.name ?? source;
                    return (
                      <tr key={def.key}>
                        <td><code>{def.key}</code></td>
                        <td><code>{formatFlagValue(resolvedValue)}</code></td>
                        <td>
                          <span className={`ff-badge${source.startsWith('override:') ? ' ff-badge--danger' : source !== BASE_POLICY_ID ? ' ff-badge--accent' : ''}`}>
                            {policyName}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================== AUDIT TAB ===================== */}
      {activeTab === 'audit' && (
        <div className="ff-stack">
          {auditQuery.isLoading ? (
            <div className="ff-empty">Loading audit log…</div>
          ) : !auditQuery.data || auditQuery.data.entries.length === 0 ? (
            <div className="ff-empty">No audit entries yet.</div>
          ) : (
            <>
              <div className="ff-table-wrap">
                <table className="ff-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Policy</th>
                      <th>Verification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditQuery.data.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td>{new Date(entry.createdAt).toLocaleString()}</td>
                        <td>{entry.actorUsername}</td>
                        <td><span className="ff-badge">{entry.action}</span></td>
                        <td>{entry.policyName ?? entry.policyId}</td>
                        <td>{entry.verificationMethod ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                  Page {auditQuery.data.page} of {auditQuery.data.totalPages} ({auditQuery.data.total} entries)
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button variant="secondary" disabled={auditPage <= 1} onClick={() => setAuditPage((p) => Math.max(1, p - 1))}>Previous</Button>
                  <Button variant="secondary" disabled={auditPage >= auditQuery.data.totalPages} onClick={() => setAuditPage((p) => p + 1)}>Next</Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ===================== CREATE / EDIT POLICY MODAL ===================== */}
      <Modal
        isOpen={editingPolicy !== null}
        onClose={() => setEditingPolicy(null)}
        onConfirm={() => void handleSavePolicy()}
        title={editingPolicy === 'new' ? 'Create feature flag policy' : `Edit "${(editingPolicy as FeatureFlagPolicy)?.name ?? ''}"`}
        confirmText={isSavingPolicy ? 'Saving…' : editingPolicy === 'new' ? 'Create policy' : 'Save changes'}
        confirmDisabled={isSavingPolicy}
      >
        <div className="ff-modal-stack">
          <div className="ff-form-grid">
            <div className="ff-field">
              <label>Policy name</label>
              <input
                type="text"
                className="ff-input"
                value={policyName}
                onChange={(e) => setPolicyName(e.target.value)}
                placeholder="e.g. Business early access"
              />
            </div>
            <div className="ff-field">
              <label>Enabled</label>
              <div style={{ paddingTop: 6 }}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={policyEnabled}
                  className={`ff-switch${policyEnabled ? ' ff-switch--checked' : ''}`}
                  onClick={() => setPolicyEnabled((v) => !v)}
                >
                  <span className="ff-switch__thumb" />
                </button>
              </div>
            </div>
          </div>

          <div className="ff-field">
            <label>Description (optional)</label>
            <input
              type="text"
              className="ff-input"
              value={policyDescription}
              onChange={(e) => setPolicyDescription(e.target.value)}
              placeholder="Explain why this policy exists"
            />
          </div>

          <StrategyEditor strategy={policyStrategy} strategies={data.strategies} onChange={setPolicyStrategy} />

          <div className="ff-changes-picker">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select
                className="ff-select"
                value={addFlagKey}
                onChange={(e) => setAddFlagKey(e.target.value as FeatureFlagKey)}
              >
                <option value="">Add a flag change…</option>
                {groupedRegistry.map(([cat, defs]) => (
                  <optgroup key={cat} label={cat}>
                    {defs.filter((d) => !(d.key in policyChanges)).map((d) => (
                      <option key={d.key} value={d.key}>{d.title} ({d.key})</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <Button
                variant="secondary"
                disabled={!addFlagKey}
                onClick={() => {
                  if (!addFlagKey) return;
                  const def = registryByKey.get(addFlagKey);
                  if (!def) return;
                  setPolicyChanges((prev) => ({ ...prev, [addFlagKey]: data.basePolicy.values[addFlagKey] }));
                  setAddFlagKey('');
                }}
              >
                Add
              </Button>
            </div>

            {Object.keys(policyChanges).length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', padding: '6px 2px' }}>
                No flag changes added yet.
              </div>
            ) : (
              Object.entries(policyChanges).map(([key, val]) => {
                const def = registryByKey.get(key as FeatureFlagKey);
                if (!def) return null;
                return (
                  <div key={key} className="ff-change-item">
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 500 }}>
                        {def.title} {def.requiresStepUp && <IconLock size={11} />}
                      </div>
                      <div className="ff-flag-row__key">{def.key}</div>
                    </div>
                    <div>
                      <FlagValueControl
                        def={def}
                        value={val as FeatureFlagValue}
                        onChange={(next) => setPolicyChanges((prev) => ({ ...prev, [key]: next }))}
                      />
                    </div>
                    <button
                      type="button"
                      className="ff-icon-btn"
                      aria-label={`Remove ${def.key}`}
                      onClick={() => {
                        setPolicyChanges((prev) => {
                          const next = { ...prev };
                          delete next[key as FeatureFlagKey];
                          return next;
                        });
                      }}
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Modal>

      {/* ===================== ARCHIVE CONFIRM ===================== */}
      <ConfirmDialog
        isOpen={archiveTarget !== null}
        title={`Archive "${archiveTarget?.name ?? ''}"?`}
        confirmText="Archive"
        isDangerous
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => {
          const target = archiveTarget;
          setArchiveTarget(null);
          if (!target) return;
          const run = async (stepUp: FeatureFlagStepUpPayload = {}) => {
            const payload = await api.staff.flags.archivePolicy(target.id, stepUp);
            setStaffPayload(payload);
            showToast(`Archived "${target.name}".`, 'success');
          };
          if (target.enabled && policyTouchesStepUpFlag(target.changes)) {
            openStepUp({
              title: `Verify archiving "${target.name}"`,
              summary: 'This active policy controls sensitive flags requiring verification.',
              danger: true,
              execute: run,
            });
          } else {
            void run().catch((err) => setError(err instanceof Error ? err.message : 'Failed to archive policy.'));
          }
        }}
      >
        <p>The policy will be removed from the active stack and can be restored from the Archived tab anytime.</p>
      </ConfirmDialog>

      {/* ===================== STEP-UP VERIFICATION MODAL ===================== */}
      <Modal
        isOpen={stepUpAction !== null}
        onClose={() => !isStepUpBusy && setStepUpAction(null)}
        onConfirm={stepUpMethod === 'email' ? () => void handleVerifyStepUpEmail() : () => void handleVerifyStepUpPasskey()}
        title={stepUpAction?.title ?? 'Verify action'}
        confirmText={isStepUpBusy ? 'Verifying…' : stepUpMethod === 'passkey' ? 'Verify with passkey' : 'Confirm & apply'}
        confirmDisabled={isStepUpBusy || (stepUpMethod === 'email' && stepUpCode.length !== EMAIL_CODE_LENGTH)}
        isDangerous={stepUpAction?.danger}
      >
        <div className="ff-modal-stack">
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>{stepUpAction?.summary}</p>
          {stepUpError && <div className="ff-error" role="alert">{stepUpError}</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            {data.hasPasskeys && browserSupportsPasskeys() && (
              <Button variant={stepUpMethod === 'passkey' ? 'primary' : 'secondary'} onClick={() => setStepUpMethod('passkey')}>
                Passkey
              </Button>
            )}
            <Button variant={stepUpMethod === 'email' ? 'primary' : 'secondary'} onClick={() => setStepUpMethod('email')}>
              Email code
            </Button>
          </div>

          {stepUpMethod === 'email' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Button variant="secondary" isLoading={isStepUpBusy} onClick={() => void handleSendStepUpEmail()}>
                  {stepUpEmailSent ? 'Resend code' : 'Send code to email'}
                </Button>
              </div>
              {stepUpEmailSent && <CodeInput value={stepUpCode} onChange={setStepUpCode} autoFocus />}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
