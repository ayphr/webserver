import {
  IconArchive,
  IconArrowDown,
  IconArrowUp,
  IconChevronLeft,
  IconChevronRight,
  IconEdit,
  IconFlame,
} from '@tabler/icons-react';
import {
  BASE_POLICY_ID,
  type FeatureFlagPolicy,
  type RolloutStrategyMetadata,
} from '@common';
import { Button, Tooltip } from '../../common';
import { formatFlagValue, formatStrategySummary } from './flagUiUtils';

export function PolicyStackTab({
  policiesTopDown,
  strategies,
  activeOverrideId,
  onToggleEnabled,
  onMovePolicy,
  onSetOverride,
  onEditPolicy,
  onArchivePolicy,
  onAdvance,
  onEditBase,
}: {
  policiesTopDown: FeatureFlagPolicy[];
  strategies: readonly RolloutStrategyMetadata[];
  activeOverrideId: string | null | undefined;
  onToggleEnabled: (policy: FeatureFlagPolicy) => void;
  onMovePolicy: (indexFromTop: number, direction: 'up' | 'down') => void;
  onSetOverride: (layerId: string | null, label: string) => void;
  onEditPolicy: (policy: FeatureFlagPolicy) => void;
  onArchivePolicy: (policy: FeatureFlagPolicy) => void;
  onAdvance: (policy: FeatureFlagPolicy, direction: 'forward' | 'back') => void;
  onEditBase: () => void;
}) {
  return (
    <div className="ff-stack">
      {policiesTopDown.length === 0 ? (
        <div className="ff-empty">No overlay policies. All traffic uses Base policy defaults.</div>
      ) : (
        policiesTopDown.map((policy, idx) => {
          const isOverride = activeOverrideId === policy.id;
          const isManual = (policy.strategy.type === 'descending_value' || policy.strategy.type === 'ascending_value')
            && policy.strategy.config.mode === 'manual';
          const entries = Object.entries(policy.changes);
          const visibleEntries = entries.slice(0, 4);
          const extraCount = entries.length - visibleEntries.length;
          return (
            <div
              key={policy.id}
              className={`ff-layer${!policy.enabled ? ' ff-layer--disabled' : ''}${isOverride ? ' ff-layer--override' : ''}`}
            >
              <div className="ff-layer__head">
                <div>
                  <div className="ff-layer__title-row">
                    <span className="ff-layer__rank">{String(policiesTopDown.length - idx).padStart(2, '0')}</span>
                    <span className="ff-layer__name">{policy.name}</span>
                    {!policy.enabled && <span className="ff-badge">Disabled</span>}
                    {isOverride && <span className="ff-badge ff-badge--danger">Override</span>}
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
                    onClick={() => onToggleEnabled(policy)}
                  >
                    <span className="ff-switch__thumb" />
                  </button>
                  <Tooltip content="Move up">
                    <button type="button" className="ff-icon-btn" disabled={idx === 0} aria-label="Move up (higher priority)" onClick={() => onMovePolicy(idx, 'up')}>
                      <IconArrowUp size={16} strokeWidth={1.5} />
                    </button>
                  </Tooltip>
                  <Tooltip content="Move down">
                    <button type="button" className="ff-icon-btn" disabled={idx === policiesTopDown.length - 1} aria-label="Move down (lower priority)" onClick={() => onMovePolicy(idx, 'down')}>
                      <IconArrowDown size={16} strokeWidth={1.5} />
                    </button>
                  </Tooltip>
                  <Button
                    variant={isOverride ? 'primary' : 'secondary'}
                    onClick={() => onSetOverride(isOverride ? null : policy.id, policy.name)}
                  >
                    <IconFlame size={16} strokeWidth={1.5} /> {isOverride ? 'Overriding' : 'Override'}
                  </Button>
                  <Tooltip content="Edit">
                    <button type="button" className="ff-icon-btn" aria-label={`Edit ${policy.name}`} onClick={() => onEditPolicy(policy)}>
                      <IconEdit size={16} strokeWidth={1.5} />
                    </button>
                  </Tooltip>
                  <Tooltip content="Archive">
                    <button type="button" className="ff-icon-btn" aria-label={`Archive ${policy.name}`} onClick={() => onArchivePolicy(policy)}>
                      <IconArchive size={16} strokeWidth={1.5} />
                    </button>
                  </Tooltip>
                </div>
              </div>

              <div className="ff-layer__meta">
                <span className="ff-badge ff-badge--accent">
                  {formatStrategySummary(policy.strategy, strategies)}
                </span>
                {isManual && (
                  <span className="ff-stage-controls">
                    <Tooltip content="Previous stage">
                      <button type="button" className="ff-icon-btn" aria-label="Previous rollout stage" onClick={() => onAdvance(policy, 'back')}>
                        <IconChevronLeft size={16} strokeWidth={1.5} />
                      </button>
                    </Tooltip>
                    <Tooltip content="Next stage">
                      <button type="button" className="ff-icon-btn" aria-label="Advance rollout stage" onClick={() => onAdvance(policy, 'forward')}>
                        <IconChevronRight size={16} strokeWidth={1.5} />
                      </button>
                    </Tooltip>
                  </span>
                )}
                <span>Updated by {policy.updatedByUsername}</span>
              </div>

              <div className="ff-chips">
                {visibleEntries.map(([k, v]) => (
                  <span key={k} className="ff-chip">{k} = {formatFlagValue(v)}</span>
                ))}
                {extraCount > 0 && <span className="ff-meta-mono">+{extraCount} more</span>}
              </div>
            </div>
          );
        })
      )}

      <div className={`ff-layer ff-layer--base${activeOverrideId === BASE_POLICY_ID ? ' ff-layer--override' : ''}`}>
        <div className="ff-layer__head">
          <div>
            <div className="ff-layer__title-row">
              <span className="ff-layer__rank">Base</span>
              <span className="ff-layer__name">Base policy</span>
              {activeOverrideId === BASE_POLICY_ID && <span className="ff-badge ff-badge--danger">Override</span>}
            </div>
            <p className="ff-layer__desc">Default values applied beneath all overlay policies.</p>
          </div>
          <div className="ff-layer__actions">
            <Button
              variant={activeOverrideId === BASE_POLICY_ID ? 'primary' : 'secondary'}
              onClick={() => onSetOverride(activeOverrideId === BASE_POLICY_ID ? null : BASE_POLICY_ID, 'Base policy')}
            >
              <IconFlame size={16} strokeWidth={1.5} /> {activeOverrideId === BASE_POLICY_ID ? 'Overriding' : 'Override'}
            </Button>
            <Button variant="secondary" onClick={onEditBase}>
              Edit defaults
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
