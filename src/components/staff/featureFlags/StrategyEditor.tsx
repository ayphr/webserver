import { useState } from 'react';
import {
  DESCENDING_PLAN_TIERS,
  type PlanTier,
  type RolloutStrategy,
  type RolloutStrategyMetadata,
  type RolloutStrategyType,
  type UserRole,
  type ValueRolloutMode,
} from '@common';
import { Checkbox, Input, Select } from '../../common';
import { ALL_SUB_STATUSES, ALL_TIERS, defaultStrategyForType } from './flagUiUtils';

export function StrategyEditor({
  strategy,
  strategies,
  onChange,
}: {
  strategy: RolloutStrategy;
  strategies: readonly RolloutStrategyMetadata[];
  onChange: (next: RolloutStrategy) => void;
}) {
  const [compositeError, setCompositeError] = useState<string | null>(null);
  const meta = strategies.find((s) => s.type === strategy.type);

  return (
    <div className="ff-strategy-stack">
      <Select
        label="Rollout strategy"
        fullWidth
        value={strategy.type}
        options={strategies.map((s) => ({
          value: s.type,
          label: `${s.title}${s.supportsGlobalFlags ? ' (global-safe)' : ''}`,
        }))}
        onChange={(e) => onChange(defaultStrategyForType(e.target.value as RolloutStrategyType))}
      />

      {meta && (
        <div className="ff-strategy-info">
          <div>{meta.description}</div>
          <div><strong>When to use:</strong> {meta.whenToUse}</div>
          <div><strong>Example:</strong> {meta.example}</div>
        </div>
      )}

      {strategy.type === 'scheduled' && (
        <div className="ff-form-grid">
          <Input
            label="Starts at (ISO UTC)"
            fullWidth
            value={strategy.startsAt}
            onChange={(e) => onChange({ ...strategy, startsAt: e.target.value })}
          />
          <Input
            label="Ends at (ISO UTC)"
            fullWidth
            value={strategy.endsAt ?? ''}
            placeholder="Optional"
            onChange={(e) => onChange({ ...strategy, endsAt: e.target.value.trim() || undefined })}
          />
        </div>
      )}

      {(strategy.type === 'descending_value' || strategy.type === 'ascending_value') && (
        <div className="ff-form-grid">
          <Select
            label="Rollout mode"
            fullWidth
            value={strategy.config.mode}
            options={[
              { value: 'manual', label: 'Manual stage stepping' },
              { value: 'auto_step', label: 'Automatic step interval' },
              { value: 'tier_schedule', label: 'Explicit tier schedule' },
            ]}
            onChange={(e) =>
              onChange({
                ...strategy,
                config: { ...strategy.config, mode: e.target.value as ValueRolloutMode },
              })
            }
          />
          {strategy.config.mode === 'manual' && (
            <Input
              label="Current stage (1–4)"
              type="number"
              min={1}
              max={4}
              fullWidth
              value={strategy.config.currentStage ?? 1}
              onChange={(e) =>
                onChange({
                  ...strategy,
                  config: { ...strategy.config, currentStage: Math.max(1, Math.min(4, Number(e.target.value) || 1)) },
                })
              }
            />
          )}
          {strategy.config.mode === 'auto_step' && (
            <>
              <Input
                label="Started at (ISO UTC)"
                fullWidth
                value={strategy.config.startedAt ?? new Date().toISOString()}
                onChange={(e) => onChange({ ...strategy, config: { ...strategy.config, startedAt: e.target.value } })}
              />
              <Input
                label="Hours per tier"
                type="number"
                min={1}
                fullWidth
                value={strategy.config.stepDurationHours ?? 24}
                onChange={(e) =>
                  onChange({ ...strategy, config: { ...strategy.config, stepDurationHours: Math.max(1, Number(e.target.value) || 24) } })
                }
              />
            </>
          )}
          <Input
            label="Within-tier percent (0–100)"
            type="number"
            min={0}
            max={100}
            fullWidth
            value={strategy.config.withinTierPercent ?? 100}
            onChange={(e) =>
              onChange({ ...strategy, config: { ...strategy.config, withinTierPercent: Math.max(0, Math.min(100, Number(e.target.value))) } })
            }
          />
          <Select
            label="Stop at tier"
            fullWidth
            value={strategy.config.stopAtTier ?? ''}
            options={[
              { value: '', label: 'All tiers' },
              ...DESCENDING_PLAN_TIERS.map((tier) => ({ value: tier, label: tier })),
            ]}
            onChange={(e) =>
              onChange({ ...strategy, config: { ...strategy.config, stopAtTier: (e.target.value || undefined) as PlanTier | undefined } })
            }
          />
        </div>
      )}

      {strategy.type === 'percentage' && (
        <div className="ff-form-grid">
          <Input
            label="Target percent (0–100)"
            type="number"
            min={0}
            max={100}
            fullWidth
            value={strategy.targetPercent}
            onChange={(e) => onChange({ ...strategy, targetPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
          />
          <Input
            label="Hash seed"
            fullWidth
            value={strategy.hashSeed ?? ''}
            placeholder="Defaults to policy ID"
            onChange={(e) => onChange({ ...strategy, hashSeed: e.target.value.trim() || undefined })}
          />
        </div>
      )}

      {strategy.type === 'tier_filter' && (
        <div className="ff-form-grid">
          <Select
            label="Mode"
            fullWidth
            value={strategy.mode}
            options={[
              { value: 'include', label: 'Include selected tiers' },
              { value: 'exclude', label: 'Exclude selected tiers' },
            ]}
            onChange={(e) => onChange({ ...strategy, mode: e.target.value as 'include' | 'exclude' })}
          />
          <div className="ff-field">
            <span className="input-label">Tiers</span>
            <div className="ff-tier-checks">
              {ALL_TIERS.map((tier) => (
                <Checkbox
                  key={tier}
                  label={tier}
                  checked={strategy.tiers.includes(tier)}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...strategy.tiers, tier]
                      : strategy.tiers.filter((t) => t !== tier);
                    onChange({ ...strategy, tiers: next });
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {(strategy.type === 'team_list' || strategy.type === 'user_list') && (
        <div className="ff-form-grid">
          <Select
            label="Mode"
            fullWidth
            value={strategy.mode}
            options={[
              { value: 'include', label: 'Include listed' },
              { value: 'exclude', label: 'Exclude listed' },
            ]}
            onChange={(e) => onChange({ ...strategy, mode: e.target.value as 'include' | 'exclude' })}
          />
          <Input
            label={strategy.type === 'team_list' ? 'Team IDs (comma-separated)' : 'User UUIDs (comma-separated)'}
            fullWidth
            value={(strategy.type === 'team_list' ? strategy.teamIds : strategy.userUuids).join(', ')}
            onChange={(e) => {
              const items = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
              if (strategy.type === 'team_list') onChange({ ...strategy, teamIds: items });
              else onChange({ ...strategy, userUuids: items });
            }}
          />
        </div>
      )}

      {strategy.type === 'role_filter' && (
        <div className="ff-tier-checks">
          {(['user', 'staff'] as UserRole[]).map((role) => (
            <Checkbox
              key={role}
              label={role}
              checked={strategy.roles.includes(role)}
              onChange={(e) => {
                const next = e.target.checked
                  ? [...strategy.roles, role]
                  : strategy.roles.filter((r) => r !== role);
                onChange({ ...strategy, roles: next });
              }}
            />
          ))}
        </div>
      )}

      {strategy.type === 'seat_count' && (
        <div className="ff-form-grid">
          <Input
            label="Min seats"
            type="number"
            fullWidth
            value={strategy.minSeats ?? ''}
            onChange={(e) => onChange({ ...strategy, minSeats: e.target.value === '' ? undefined : Number(e.target.value) })}
          />
          <Input
            label="Max seats"
            type="number"
            fullWidth
            value={strategy.maxSeats ?? ''}
            onChange={(e) => onChange({ ...strategy, maxSeats: e.target.value === '' ? undefined : Number(e.target.value) })}
          />
        </div>
      )}

      {strategy.type === 'account_age' && (
        <div className="ff-form-grid">
          <Select
            label="Subject"
            fullWidth
            value={strategy.subject}
            options={[
              { value: 'team', label: 'Team age' },
              { value: 'user', label: 'User age' },
            ]}
            onChange={(e) => onChange({ ...strategy, subject: e.target.value as 'team' | 'user' })}
          />
          <Input
            label="Min days"
            type="number"
            fullWidth
            value={strategy.minDays ?? ''}
            onChange={(e) => onChange({ ...strategy, minDays: e.target.value === '' ? undefined : Number(e.target.value) })}
          />
          <Input
            label="Max days"
            type="number"
            fullWidth
            value={strategy.maxDays ?? ''}
            onChange={(e) => onChange({ ...strategy, maxDays: e.target.value === '' ? undefined : Number(e.target.value) })}
          />
        </div>
      )}

      {strategy.type === 'subscription_status' && (
        <div className="ff-tier-checks">
          {ALL_SUB_STATUSES.map((status) => (
            <Checkbox
              key={status}
              label={status}
              checked={strategy.statuses.includes(status)}
              onChange={(e) => {
                const next = e.target.checked
                  ? [...strategy.statuses, status]
                  : strategy.statuses.filter((s) => s !== status);
                onChange({ ...strategy, statuses: next });
              }}
            />
          ))}
        </div>
      )}

      {strategy.type === 'credit_balance' && (
        <div className="ff-form-grid">
          <Input
            label="Min available credits"
            type="number"
            fullWidth
            value={strategy.minAvailable ?? ''}
            onChange={(e) => onChange({ ...strategy, minAvailable: e.target.value === '' ? undefined : Number(e.target.value) })}
          />
          <Input
            label="Max available credits"
            type="number"
            fullWidth
            value={strategy.maxAvailable ?? ''}
            onChange={(e) => onChange({ ...strategy, maxAvailable: e.target.value === '' ? undefined : Number(e.target.value) })}
          />
        </div>
      )}

      {strategy.type === 'composite' && (
        <div className="ff-field">
          <Select
            label={`Composite operator (${strategy.operator})`}
            value={strategy.operator}
            options={[
              { value: 'AND', label: 'AND' },
              { value: 'OR', label: 'OR' },
            ]}
            onChange={(e) => onChange({ ...strategy, operator: e.target.value as 'AND' | 'OR' })}
          />
          <textarea
            className="ff-textarea"
            defaultValue={JSON.stringify(strategy.rules, null, 2)}
            aria-invalid={Boolean(compositeError)}
            onBlur={(e) => {
              try {
                const parsed = JSON.parse(e.target.value) as RolloutStrategy[];
                if (Array.isArray(parsed)) {
                  setCompositeError(null);
                  onChange({ ...strategy, rules: parsed });
                } else {
                  setCompositeError('Rules must be a JSON array');
                }
              } catch {
                setCompositeError('Invalid JSON — previous rules kept');
              }
            }}
          />
          {compositeError && <span className="ff-field-error" role="alert">{compositeError}</span>}
        </div>
      )}
    </div>
  );
}
