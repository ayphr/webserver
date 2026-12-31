import { IconPlayerPlay } from '@tabler/icons-react';
import {
  BASE_POLICY_ID,
  type FeatureFlagDefinition,
  type FeatureFlagPolicy,
  type FeatureFlagSimulationInput,
  type FeatureFlagSimulationResult,
  type FeatureFlagValue,
  type PlanTier,
  type UserRole,
} from '@common';
import { Button, Input, Select } from '../../common';
import { ALL_TIERS, formatFlagValue } from './flagUiUtils';

export function SimulatorTab({
  simInput,
  simResult,
  isSimulating,
  registry,
  policies,
  onInputChange,
  onRunSimulation,
}: {
  simInput: FeatureFlagSimulationInput;
  simResult: FeatureFlagSimulationResult | null;
  isSimulating: boolean;
  registry: readonly FeatureFlagDefinition[];
  policies: readonly FeatureFlagPolicy[];
  onInputChange: (updater: (prev: FeatureFlagSimulationInput) => FeatureFlagSimulationInput) => void;
  onRunSimulation: () => void;
}) {
  return (
    <div className="ff-stack">
      <div className="ff-layer">
        <div className="ff-form-grid">
          <Input
            label="Team ID"
            fullWidth
            placeholder="Optional, overrides synthetic"
            value={simInput.teamId ?? ''}
            onChange={(e) => onInputChange((p) => ({ ...p, teamId: e.target.value.trim() || undefined }))}
          />
          <Input
            label="User UUID"
            fullWidth
            placeholder="Optional"
            value={simInput.userUuid ?? ''}
            onChange={(e) => onInputChange((p) => ({ ...p, userUuid: e.target.value.trim() || undefined }))}
          />
          <Select
            label="Plan tier"
            fullWidth
            value={simInput.synthetic?.planTier ?? 'free'}
            options={ALL_TIERS.map((t) => ({ value: t, label: t }))}
            onChange={(e) => onInputChange((p) => ({ ...p, synthetic: { ...p.synthetic, planTier: e.target.value as PlanTier } }))}
          />
          <Select
            label="Role"
            fullWidth
            value={simInput.synthetic?.userRole ?? 'user'}
            options={[
              { value: 'user', label: 'user' },
              { value: 'staff', label: 'staff' },
            ]}
            onChange={(e) => onInputChange((p) => ({ ...p, synthetic: { ...p.synthetic, userRole: e.target.value as UserRole } }))}
          />
          <Input
            label="Seat count"
            type="number"
            fullWidth
            value={simInput.synthetic?.seatCount ?? 1}
            onChange={(e) => onInputChange((p) => ({ ...p, synthetic: { ...p.synthetic, seatCount: Number(e.target.value) || 0 } }))}
          />
          <Input
            label="Team age (days)"
            type="number"
            fullWidth
            value={simInput.synthetic?.teamAgeDays ?? 30}
            onChange={(e) => onInputChange((p) => ({ ...p, synthetic: { ...p.synthetic, teamAgeDays: Number(e.target.value) || 0 } }))}
          />
          <Input
            label="Available credits"
            type="number"
            fullWidth
            value={simInput.synthetic?.availableCredits ?? 100}
            onChange={(e) => onInputChange((p) => ({ ...p, synthetic: { ...p.synthetic, availableCredits: Number(e.target.value) || 0 } }))}
          />
          <Input
            label="Evaluate at (ISO UTC)"
            fullWidth
            placeholder="Now"
            value={simInput.at ?? ''}
            onChange={(e) => onInputChange((p) => ({ ...p, at: e.target.value.trim() || undefined }))}
          />
        </div>
        <div className="ff-actions-end">
          <Button variant="primary" isLoading={isSimulating} onClick={onRunSimulation}>
            <IconPlayerPlay size={16} strokeWidth={1.5} /> Simulate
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
              {registry.map((def) => {
                const source = (simResult.sources as Record<string, string>)[def.key] ?? BASE_POLICY_ID;
                const resolvedValue = (simResult.flags as Record<string, FeatureFlagValue>)[def.key];
                const policyName = source === BASE_POLICY_ID
                  ? 'Base Policy'
                  : policies.find((p) => p.id === source)?.name ?? source;
                return (
                  <tr key={def.key}>
                    <td><code>{def.key}</code></td>
                    <td className="ff-tabular"><code>{formatFlagValue(resolvedValue)}</code></td>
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
  );
}
