import {
  IconArchive,
  IconArrowDown,
  IconArrowUp,
  IconChevronLeft,
  IconChevronRight,
  IconEdit,
} from '@tabler/icons-react';
import {
  BASE_POLICY_ID,
  type FeatureFlagPolicy,
  type RolloutStrategyMetadata,
} from '@common';
import { Button, Tooltip } from '../../common';
import { formatStrategySummary } from './flagUiUtils';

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
    <div className="ff-ledger">
      {policiesTopDown.length === 0 ? (
        <div className="ff-ledger-empty">No overlay policies. All traffic uses Base policy defaults.</div>
      ) : (
        policiesTopDown.map((policy, idx) => {
          const isOverride = activeOverrideId === policy.id;
          const isManual = (policy.strategy.type === 'descending_value' || policy.strategy.type === 'ascending_value')
            && policy.strategy.config.mode === 'manual';
          const flagCount = Object.keys(policy.changes).length;
          return (
            <div
              key={policy.id}
              className={`ff-stack-row${!policy.enabled ? ' ff-stack-row--disabled' : ''}${isOverride ? ' ff-stack-row--override' : ''}`}
            >
              <span className="ff-layer__rank">{String(policiesTopDown.length - idx).padStart(2, '0')}</span>
              <div className="ff-stack-row__main">
                <div className="ff-stack-row__title">
                  <span className="ff-layer__name">{policy.name}</span>
                  {!policy.enabled && <span className="ff-badge">Disabled</span>}
                  {isOverride && <span className="ff-badge ff-badge--danger">Override</span>}
                </div>
                <span className="ff-stack-row__meta">
                  {formatStrategySummary(policy.strategy, strategies)}
                </span>
              </div>
              <span className="ff-meta-mono ff-stack-row__count">
                {flagCount} flag{flagCount === 1 ? '' : 's'}
              </span>
              <div className="ff-stack-row__actions">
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
                  <button type="button" className="ff-icon-btn" disabled={idx === 0} aria-label="Move up" onClick={() => onMovePolicy(idx, 'up')}>
                    <IconArrowUp size={16} strokeWidth={1.5} />
                  </button>
                </Tooltip>
                <Tooltip content="Move down">
                  <button type="button" className="ff-icon-btn" disabled={idx === policiesTopDown.length - 1} aria-label="Move down" onClick={() => onMovePolicy(idx, 'down')}>
                    <IconArrowDown size={16} strokeWidth={1.5} />
                  </button>
                </Tooltip>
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
          );
        })
      )}

      <div className={`ff-stack-row ff-stack-row--base${activeOverrideId === BASE_POLICY_ID ? ' ff-stack-row--override' : ''}`}>
        <span className="ff-layer__rank">Base</span>
        <div className="ff-stack-row__main">
          <div className="ff-stack-row__title">
            <span className="ff-layer__name">Base policy</span>
            {activeOverrideId === BASE_POLICY_ID && <span className="ff-badge ff-badge--danger">Override</span>}
          </div>
          <span className="ff-stack-row__meta">Defaults beneath all overlays</span>
        </div>
        <span className="ff-meta-mono ff-stack-row__count">All</span>
        <div className="ff-stack-row__actions">
          <Button
            variant={activeOverrideId === BASE_POLICY_ID ? 'primary' : 'secondary'}
            onClick={() => onSetOverride(activeOverrideId === BASE_POLICY_ID ? null : BASE_POLICY_ID, 'Base policy')}
          >
            {activeOverrideId === BASE_POLICY_ID ? 'Disable override' : 'Override'}
          </Button>
          <Button variant="secondary" onClick={onEditBase}>Edit</Button>
        </div>
      </div>
    </div>
  );
}
