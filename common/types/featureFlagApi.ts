import type {
  FeatureFlagDefinition,
  FeatureFlagKey,
  FeatureFlagValue,
  FeatureFlagValueMap,
  PartialFeatureFlagValues,
} from './featureFlags';
import type {
  RolloutStrategy,
  RolloutStrategyMetadata,
} from './featureFlagStrategies';
import type { PlanTier } from './plans';
import type { PaidSubscriptionStatus } from './subscription';
import type { UserRole } from './user';

export const BASE_POLICY_ID = 'base' as const;

export type FeatureFlagVerificationMethod = 'email' | 'passkey';

export type BaseFeatureFlagPolicy = {
  id: typeof BASE_POLICY_ID;
  isBase: true;
  values: FeatureFlagValueMap;
  version: number;
  updatedAt?: string;
  updatedByUuid?: string;
  updatedByUsername?: string;
};

export type FeatureFlagPolicy = {
  id: string;
  isBase: false;
  name: string;
  description?: string;
  /** Higher position takes precedence over lower position. */
  position: number;
  enabled: boolean;
  archived: boolean;
  archivedAt?: string;
  archivedByUuid?: string;
  archivedByUsername?: string;
  changes: PartialFeatureFlagValues;
  strategy: RolloutStrategy;
  version: number;
  createdAt: string;
  createdByUuid: string;
  createdByUsername: string;
  updatedAt: string;
  updatedByUuid: string;
  updatedByUsername: string;
};

export type FeatureFlagState = {
  /** When set to 'base' or an overlay policy ID, that layer overrides all others immediately. */
  overrideLayerId: string | null;
  overrideActivatedAt?: string;
  overrideActivatedByUuid?: string;
  overrideActivatedByUsername?: string;
  stackVersion: number;
};

export type FeatureFlagAuditAction =
  | 'base_update'
  | 'create'
  | 'update'
  | 'enable'
  | 'disable'
  | 'reorder'
  | 'archive'
  | 'restore'
  | 'advance_stage'
  | 'override_enable'
  | 'override_disable';

export type FeatureFlagAuditEntry = {
  id: string;
  policyId: string;
  policyName?: string;
  action: FeatureFlagAuditAction;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  actorUuid: string;
  actorUsername: string;
  verificationMethod?: FeatureFlagVerificationMethod;
  createdAt: string;
};

export type FeatureFlagStepUpPayload = {
  verificationMethod?: FeatureFlagVerificationMethod;
  code?: string;
  challengeId?: string;
  response?: unknown;
};

export type PublicGlobalFeatureFlagsPayload = {
  flags: Partial<FeatureFlagValueMap>;
  stackVersion: number;
  evaluatedAt: string;
};

export type ClientFeatureFlagsPayload = {
  flags: Partial<FeatureFlagValueMap>;
  teamId: string | null;
  stackVersion: number;
  evaluatedAt: string;
};

export type StaffFeatureFlagsPayload = {
  basePolicy: BaseFeatureFlagPolicy;
  policies: FeatureFlagPolicy[];
  archivedPolicies: FeatureFlagPolicy[];
  state: FeatureFlagState;
  registry: readonly FeatureFlagDefinition[];
  strategies: readonly RolloutStrategyMetadata[];
  hasPasskeys: boolean;
};

export type UpdateBaseFeatureFlagPolicyRequest = FeatureFlagStepUpPayload & {
  values: PartialFeatureFlagValues;
  expectedVersion?: number;
};

export type CreateFeatureFlagPolicyRequest = FeatureFlagStepUpPayload & {
  name: string;
  description?: string;
  position?: number;
  enabled?: boolean;
  changes: PartialFeatureFlagValues;
  strategy: RolloutStrategy;
};

export type UpdateFeatureFlagPolicyRequest = FeatureFlagStepUpPayload & {
  name?: string;
  description?: string;
  position?: number;
  enabled?: boolean;
  changes?: PartialFeatureFlagValues;
  strategy?: RolloutStrategy;
  expectedVersion?: number;
};

export type ReorderFeatureFlagPoliciesRequest = FeatureFlagStepUpPayload & {
  /** Ordered list of policy IDs from lowest precedence to highest precedence. */
  orderedPolicyIds: string[];
  expectedStackVersion: number;
};

export type AdvanceFeatureFlagPolicyRequest = {
  direction: 'forward' | 'back';
};

export type SetFeatureFlagOverrideRequest = FeatureFlagStepUpPayload & {
  layerId: string | null;
};

export type FeatureFlagSimulationInput = {
  teamId?: string;
  userUuid?: string;
  synthetic?: {
    planTier?: PlanTier;
    seatCount?: number;
    teamAgeDays?: number;
    userAgeDays?: number;
    subscriptionStatus?: 'free' | PaidSubscriptionStatus;
    availableCredits?: number;
    userRole?: UserRole;
  };
  at?: string;
};

export type FeatureFlagSimulationResult = {
  flags: FeatureFlagValueMap;
  sources: Record<FeatureFlagKey, string>;
  matchedPolicyIds: string[];
  overrideActive: string | null;
  evaluatedAt: string;
};

export type FeatureFlagAuditPayload = {
  entries: FeatureFlagAuditEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type FeatureFlagsUpdatedEvent = {
  type: 'feature_flags.updated';
  scope: 'global' | 'full';
  stackVersion: number;
};

export type { FeatureFlagValue };
