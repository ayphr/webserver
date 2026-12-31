import type { FeatureFlagPolicy } from '@common';
import { Button } from '../../common';
import { formatFlagValue } from './flagUiUtils';

export function ArchivedPoliciesTab({
  archivedPolicies,
  onRestore,
}: {
  archivedPolicies: FeatureFlagPolicy[];
  onRestore: (policy: FeatureFlagPolicy) => void;
}) {
  return (
    <div className="ff-stack">
      {archivedPolicies.length === 0 ? (
        <div className="ff-empty">No archived policies.</div>
      ) : (
        archivedPolicies.map((policy) => (
          <div key={policy.id} className="ff-layer ff-layer--disabled">
            <div className="ff-layer__head">
              <div>
                <div className="ff-layer__title-row">
                  <span className="ff-layer__name">{policy.name}</span>
                  <span className="ff-badge">Archived</span>
                </div>
                {policy.description && <p className="ff-layer__desc">{policy.description}</p>}
              </div>
              <Button variant="secondary" onClick={() => onRestore(policy)}>
                Restore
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
  );
}
