import { useMemo, useState } from 'react';
import { IconChevronDown, IconChevronRight, IconLock } from '@tabler/icons-react';
import type {
  FeatureFlagDefinition,
  FeatureFlagKey,
  FeatureFlagValue,
  PartialFeatureFlagValues,
} from '@common';
import { Button, Checkbox, Input, Tooltip } from '../../common';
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
  const [search, setSearch] = useState('');
  const [modifiedOnly, setModifiedOnly] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const first = groupedRegistry[0]?.[0];
    return first ? new Set([first]) : new Set();
  });

  const normalizedQuery = search.trim().toLowerCase();

  const filteredGroups = useMemo(() => {
    return groupedRegistry
      .map(([category, defs]) => {
        const filtered = defs.filter((def) => {
          const isDirty = def.key in baseDraft;
          if (modifiedOnly && !isDirty) return false;
          if (!normalizedQuery) return true;
          return (
            def.title.toLowerCase().includes(normalizedQuery)
            || def.key.toLowerCase().includes(normalizedQuery)
            || def.description.toLowerCase().includes(normalizedQuery)
            || category.toLowerCase().includes(normalizedQuery)
          );
        });
        return [category, filtered] as const;
      })
      .filter(([, defs]) => defs.length > 0);
  }, [groupedRegistry, baseDraft, modifiedOnly, normalizedQuery]);

  const toggleCategory = (category: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const allExpanded = filteredGroups.length > 0 && filteredGroups.every(([c]) => expanded.has(c));

  const toggleAll = () => {
    if (allExpanded) {
      setExpanded(new Set());
    } else {
      setExpanded(new Set(filteredGroups.map(([c]) => c)));
    }
  };

  return (
    <div className="ff-stack">
      <div className="ff-ledger-toolbar">
        <div className="ff-ledger-search">
          <Input
            placeholder="Search flags"
            fullWidth
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search base policy flags"
          />
        </div>
        <div className="ff-inline-actions">
          <Checkbox
            label="Modified only"
            checked={modifiedOnly}
            onChange={(e) => setModifiedOnly(e.target.checked)}
          />
          <Button variant="secondary" onClick={toggleAll}>
            {allExpanded ? 'Collapse all' : 'Expand all'}
          </Button>
        </div>
      </div>

      {filteredGroups.length === 0 ? (
        <div className="ff-empty">No flags match your filter.</div>
      ) : (
        <div className="ff-ledger">
          {filteredGroups.map(([category, defs]) => {
            const dirtyCount = defs.filter((d) => d.key in baseDraft).length;
            const isOpen = Boolean(normalizedQuery) || modifiedOnly || dirtyCount > 0 || expanded.has(category);
            return (
              <div key={category} className="ff-accordion">
                <button
                  type="button"
                  className="ff-accordion__trigger"
                  aria-expanded={isOpen}
                  onClick={() => toggleCategory(category)}
                >
                  <span className="ff-accordion__title">
                    {isOpen
                      ? <IconChevronDown size={16} strokeWidth={1.5} />
                      : <IconChevronRight size={16} strokeWidth={1.5} />}
                    <span>{category}</span>
                    {dirtyCount > 0 && <span className="ff-dirty-dot" aria-label={`${dirtyCount} modified`} />}
                  </span>
                  <span className="ff-meta-mono">{defs.length}</span>
                </button>
                {isOpen && (
                  <div className="ff-accordion__body">
                    {defs.map((def) => {
                      const isDirty = def.key in baseDraft;
                      const draftMap = baseDraft as Record<string, FeatureFlagValue>;
                      const currentVal = (isDirty ? draftMap[def.key] : baseValues[def.key]) as FeatureFlagValue;
                      return (
                        <div key={def.key} className={`ff-compact-row${isDirty ? ' ff-compact-row--dirty' : ''}`}>
                          <div className="ff-compact-row__info">
                            <div className="ff-compact-row__title">
                              <Tooltip content={def.description}>
                                <span className="ff-compact-row__label">{def.title}</span>
                              </Tooltip>
                              {def.requiresStepUp && <IconLock size={14} strokeWidth={1.5} className="ff-icon-danger" aria-label="Requires step-up verification" />}
                              {def.scope === 'global' && <span className="ff-badge">Global</span>}
                              {isDirty && <span className="ff-badge ff-badge--accent">Modified</span>}
                            </div>
                            <span className="ff-flag-row__key">{def.key}</span>
                          </div>
                          <div className="ff-compact-row__control">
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
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
