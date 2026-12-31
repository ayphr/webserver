import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { IconFlame, IconPlus } from '@tabler/icons-react';
import {
  BASE_POLICY_ID,
  EMAIL_CODE_LENGTH,
  type FeatureFlagDefinition,
  type FeatureFlagKey,
  type FeatureFlagPolicy,
  type FeatureFlagSimulationInput,
  type FeatureFlagSimulationResult,
  type FeatureFlagStepUpPayload,
  type FeatureFlagValue,
  type PartialFeatureFlagValues,
  type RolloutStrategy,
  type StaffFeatureFlagsPayload,
} from '@common';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query/keys';
import { useToast } from '../../context';
import { browserSupportsPasskeys } from '../../lib/passkeys';
import { Button, ConfirmDialog, SkeletonRows, createTabKeyDownHandler } from '../common';
import { ArchivedPoliciesTab } from './featureFlags/ArchivedPoliciesTab';
import { AuditLogTab } from './featureFlags/AuditLogTab';
import { BasePolicyTab } from './featureFlags/BasePolicyTab';
import { PolicyEditorModal } from './featureFlags/PolicyEditorModal';
import { PolicyStackTab } from './featureFlags/PolicyStackTab';
import { SimulatorTab } from './featureFlags/SimulatorTab';
import { StepUpModal, type PendingStepUpAction } from './featureFlags/StepUpModal';
import './FeatureFlagsPanel.css';

type TabId = 'stack' | 'base' | 'archived' | 'simulator' | 'audit';

export function FeatureFlagsPanel() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<TabId>('stack');
  const [error, setError] = useState<string | null>(null);

  const handleTabKeyDown = createTabKeyDownHandler<TabId>(setActiveTab);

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
        summary: 'This policy modifies one or more sensitive flags that require staff verification.',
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

  const handleRestorePolicy = async (policy: FeatureFlagPolicy) => {
    try {
      const payload = await api.staff.flags.restorePolicy(policy.id);
      setStaffPayload(payload);
      showToast(`Restored "${policy.name}".`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore policy.');
    }
  };

  if (flagsQuery.isLoading) {
    return <SkeletonRows count={4} height={72} />;
  }

  if (flagsQuery.isError || !data) {
    return (
      <div className="ff-error" role="alert">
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
              <IconFlame size={16} strokeWidth={1.5} />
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
        <div className="ui-tabs" role="tablist" aria-label="Feature flags views" onKeyDown={handleTabKeyDown}>
          <button type="button" role="tab" data-tab-id="stack" aria-selected={activeTab === 'stack'} className={`ui-tab${activeTab === 'stack' ? ' ui-tab--active' : ''}`} onClick={() => setActiveTab('stack')}>
            Stack <span className="ff-tab-count">{data.policies.length}</span>
          </button>
          <button type="button" role="tab" data-tab-id="base" aria-selected={activeTab === 'base'} className={`ui-tab${activeTab === 'base' ? ' ui-tab--active' : ''}`} onClick={() => setActiveTab('base')}>
            Base policy
          </button>
          <button type="button" role="tab" data-tab-id="archived" aria-selected={activeTab === 'archived'} className={`ui-tab${activeTab === 'archived' ? ' ui-tab--active' : ''}`} onClick={() => setActiveTab('archived')}>
            Archived <span className="ff-tab-count">{data.archivedPolicies.length}</span>
          </button>
          <button type="button" role="tab" data-tab-id="simulator" aria-selected={activeTab === 'simulator'} className={`ui-tab${activeTab === 'simulator' ? ' ui-tab--active' : ''}`} onClick={() => setActiveTab('simulator')}>
            Simulator
          </button>
          <button type="button" role="tab" data-tab-id="audit" aria-selected={activeTab === 'audit'} className={`ui-tab${activeTab === 'audit' ? ' ui-tab--active' : ''}`} onClick={() => setActiveTab('audit')}>
            Audit
          </button>
        </div>

        <div className="ff-toolbar__actions">
          <span className="ff-meta-mono">v{data.state.stackVersion}</span>
          {activeTab === 'stack' && (
            <Button variant="primary" onClick={openCreatePolicy}>
              <IconPlus size={16} strokeWidth={1.5} /> New policy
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

      {activeTab === 'stack' && (
        <PolicyStackTab
          policiesTopDown={policiesTopDown}
          strategies={data.strategies}
          activeOverrideId={activeOverrideId}
          onToggleEnabled={(policy) => void handleToggleEnabled(policy)}
          onMovePolicy={(idx, dir) => void handleMovePolicy(idx, dir)}
          onSetOverride={handleSetOverride}
          onEditPolicy={openEditPolicy}
          onArchivePolicy={setArchiveTarget}
          onAdvance={(policy, dir) => void handleAdvance(policy, dir)}
          onEditBase={() => setActiveTab('base')}
        />
      )}

      {activeTab === 'base' && (
        <BasePolicyTab
          groupedRegistry={groupedRegistry}
          baseValues={data.basePolicy.values as Record<string, FeatureFlagValue>}
          baseDraft={baseDraft}
          onChange={(key, next) => setBaseDraft((prev) => ({ ...prev, [key]: next }))}
        />
      )}

      {activeTab === 'archived' && (
        <ArchivedPoliciesTab
          archivedPolicies={data.archivedPolicies}
          onRestore={(policy) => void handleRestorePolicy(policy)}
        />
      )}

      {activeTab === 'simulator' && (
        <SimulatorTab
          simInput={simInput}
          simResult={simResult}
          isSimulating={isSimulating}
          registry={data.registry}
          policies={data.policies}
          onInputChange={setSimInput}
          onRunSimulation={() => void handleRunSimulation()}
        />
      )}

      {activeTab === 'audit' && (
        <AuditLogTab
          isLoading={auditQuery.isLoading}
          data={auditQuery.data}
          auditPage={auditPage}
          onPageChange={setAuditPage}
        />
      )}

      <PolicyEditorModal
        editingPolicy={editingPolicy}
        data={data}
        groupedRegistry={groupedRegistry}
        registryByKey={registryByKey}
        policyName={policyName}
        policyDescription={policyDescription}
        policyEnabled={policyEnabled}
        policyStrategy={policyStrategy}
        policyChanges={policyChanges}
        addFlagKey={addFlagKey}
        isSavingPolicy={isSavingPolicy}
        onClose={() => setEditingPolicy(null)}
        onSave={() => void handleSavePolicy()}
        onPolicyNameChange={setPolicyName}
        onPolicyDescriptionChange={setPolicyDescription}
        onPolicyEnabledChange={setPolicyEnabled}
        onPolicyStrategyChange={setPolicyStrategy}
        onPolicyChangesChange={setPolicyChanges}
        onAddFlagKeyChange={setAddFlagKey}
      />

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

      <StepUpModal
        action={stepUpAction}
        hasPasskeys={data.hasPasskeys}
        method={stepUpMethod}
        code={stepUpCode}
        emailSent={stepUpEmailSent}
        error={stepUpError}
        isBusy={isStepUpBusy}
        onClose={() => setStepUpAction(null)}
        onMethodChange={setStepUpMethod}
        onCodeChange={setStepUpCode}
        onSendEmail={() => void handleSendStepUpEmail()}
        onVerifyEmail={() => void handleVerifyStepUpEmail()}
        onVerifyPasskey={() => void handleVerifyStepUpPasskey()}
      />
    </div>
  );
}
