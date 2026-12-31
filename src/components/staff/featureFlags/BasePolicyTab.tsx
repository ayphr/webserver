import { IconLock } from '@tabler/icons-react';
import type {
  FeatureFlagDefinition,
  FeatureFlagKey,
  FeatureFlagValue,
  PartialFeatureFlagValues,
} from '@common';
import { FlagValueControl } from './FlagValueControl';

export function BasePolicyTab({
  groupedRegistry,
  baseValues,
  baseDraft,
  onChange,
}: {
  groupedRegistry: Array<[string, FeatureFlagDefinition[]]>;
  baseValues: Record<string, FeatureFlagValue>;
  baseDraft: PartialFeatureFlagValues;
  onChange: (key: FeatureFlagKey, next: FeatureFlagValue) => void;
}) {
  return (
    <div className="ff-stack">
      {groupedRegistry.map(([category, defs]) => (
        <div key={category} className="ff-category">
          <div className="ff-category__header">{category}</div>
          {defs.map((def) => {
            const isDirty = def.key in baseDraft;
            const draftMap = baseDraft as Record<string, FeatureFlagValue>;
            const currentVal = (isDirty ? draftMap[def.key] : baseValues[def.key]) as FeatureFlagValue;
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
                    onChange={(next) => onChange(def.key as FeatureFlagKey, next)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
