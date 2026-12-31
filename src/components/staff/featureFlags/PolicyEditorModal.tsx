import { IconLock, IconTrash } from '@tabler/icons-react';
import type {
  FeatureFlagDefinition,
  FeatureFlagKey,
  FeatureFlagPolicy,
  FeatureFlagValue,
  PartialFeatureFlagValues,
  RolloutStrategy,
  StaffFeatureFlagsPayload,
} from '@common';
import { Button, Input, Modal, Select, Tooltip, type SelectOption } from '../../common';
import { FlagValueControl } from './FlagValueControl';
import { StrategyEditor } from './StrategyEditor';

export function PolicyEditorModal({
  editingPolicy,
  data,
  groupedRegistry,
  registryByKey,
  policyName,
  policyDescription,
  policyEnabled,
  policyStrategy,
  policyChanges,
  addFlagKey,
  isSavingPolicy,
  onClose,
  onSave,
  onPolicyNameChange,
  onPolicyDescriptionChange,
  onPolicyEnabledChange,
  onPolicyStrategyChange,
  onPolicyChangesChange,
  onAddFlagKeyChange,
}: {
  editingPolicy: FeatureFlagPolicy | 'new' | null;
  data: StaffFeatureFlagsPayload;
  groupedRegistry: Array<[string, FeatureFlagDefinition[]]>;
  registryByKey: Map<string, FeatureFlagDefinition>;
  policyName: string;
  policyDescription: string;
  policyEnabled: boolean;
  policyStrategy: RolloutStrategy;
  policyChanges: PartialFeatureFlagValues;
  addFlagKey: FeatureFlagKey | '';
  isSavingPolicy: boolean;
  onClose: () => void;
  onSave: () => void;
  onPolicyNameChange: (value: string) => void;
  onPolicyDescriptionChange: (value: string) => void;
  onPolicyEnabledChange: (updater: (v: boolean) => boolean) => void;
  onPolicyStrategyChange: (strategy: RolloutStrategy) => void;
  onPolicyChangesChange: (updater: (prev: PartialFeatureFlagValues) => PartialFeatureFlagValues) => void;
  onAddFlagKeyChange: (key: FeatureFlagKey | '') => void;
}) {
  const availableFlagOptions: SelectOption[] = groupedRegistry.flatMap(([cat, defs]) =>
    defs
      .filter((d) => !(d.key in policyChanges))
      .map((d) => ({ value: d.key, label: `${cat} · ${d.title}` })),
  );

  return (
    <Modal
      isOpen={editingPolicy !== null}
      onClose={onClose}
      onConfirm={onSave}
      title={editingPolicy === 'new' ? 'New policy' : `Edit "${(editingPolicy as FeatureFlagPolicy)?.name ?? ''}"`}
      confirmText={isSavingPolicy ? 'Saving…' : editingPolicy === 'new' ? 'Create policy' : 'Save changes'}
      confirmDisabled={isSavingPolicy}
    >
      <div className="ff-modal-stack">
        <div className="ff-form-grid">
          <Input
            label="Policy name"
            fullWidth
            value={policyName}
            onChange={(e) => onPolicyNameChange(e.target.value)}
            placeholder="Business early access"
          />
          <div className="ff-field">
            <span className="input-label">Enabled</span>
            <div className="ff-switch-row">
              <button
                type="button"
                role="switch"
                aria-checked={policyEnabled}
                aria-label="Enable policy"
                className={`ff-switch${policyEnabled ? ' ff-switch--checked' : ''}`}
                onClick={() => onPolicyEnabledChange((v) => !v)}
              >
                <span className="ff-switch__thumb" />
              </button>
            </div>
          </div>
        </div>

        <Input
          label="Description"
          fullWidth
          value={policyDescription}
          onChange={(e) => onPolicyDescriptionChange(e.target.value)}
          placeholder="Optional note on why this policy exists"
        />

        <StrategyEditor strategy={policyStrategy} strategies={data.strategies} onChange={onPolicyStrategyChange} />

        <div className="ff-changes-picker">
          <div className="ff-picker-row">
            <Select
              fullWidth
              placeholder="Add a flag change"
              value={addFlagKey}
              options={availableFlagOptions}
              onChange={(e) => onAddFlagKeyChange(e.target.value as FeatureFlagKey)}
            />
            <Button
              variant="secondary"
              disabled={!addFlagKey}
              onClick={() => {
                if (!addFlagKey) return;
                const def = registryByKey.get(addFlagKey);
                if (!def) return;
                onPolicyChangesChange((prev) => ({ ...prev, [addFlagKey]: data.basePolicy.values[addFlagKey] }));
                onAddFlagKeyChange('');
              }}
            >
              Add
            </Button>
          </div>

          {Object.keys(policyChanges).length === 0 ? (
            <div className="ff-picker-empty">No flag changes added yet.</div>
          ) : (
            Object.entries(policyChanges).map(([key, val]) => {
              const def = registryByKey.get(key as FeatureFlagKey);
              if (!def) return null;
              return (
                <div key={key} className="ff-change-item">
                  <div>
                    <div className="ff-change-item__title">
                      {def.title} {def.requiresStepUp && <IconLock size={14} strokeWidth={1.5} aria-label="Requires step-up verification" />}
                    </div>
                    <div className="ff-flag-row__key">{def.key}</div>
                  </div>
                  <div>
                    <FlagValueControl
                      def={def}
                      value={val as FeatureFlagValue}
                      onChange={(next) => onPolicyChangesChange((prev) => ({ ...prev, [key]: next }))}
                    />
                  </div>
                  <Tooltip content="Remove flag">
                    <button
                      type="button"
                      className="ff-icon-btn"
                      aria-label={`Remove ${def.key}`}
                      onClick={() => {
                        onPolicyChangesChange((prev) => {
                          const next = { ...prev };
                          delete next[key as FeatureFlagKey];
                          return next;
                        });
                      }}
                    >
                      <IconTrash size={16} strokeWidth={1.5} />
                    </button>
                  </Tooltip>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
