import { randomUUID } from 'node:crypto';
import {
  BASE_POLICY_ID,
  evaluateFeatureFlags,
  FEATURE_FLAG_REGISTRY,
  getClientExposedFlagKeys,
  getGlobalFlagKeys,
  getOrderedTiersForStrategy,
  getSeedFlagValues,
  isFeatureFlagKey,
  mergeBaseValues,
  validateFeatureFlagChanges,
  validatePolicyStrategyForChanges,
  type BaseFeatureFlagPolicy,
  type FeatureFlagAuditAction,
  type FeatureFlagAuditEntry,
  type FeatureFlagAuditPayload,
  type FeatureFlagEvaluationContext,
  type FeatureFlagEvaluationResult,
  type FeatureFlagKey,
  type FeatureFlagPolicy,
  type FeatureFlagState,
  type FeatureFlagValue,
  type FeatureFlagValueMap,
  type FeatureFlagVerificationMethod,
  type PartialFeatureFlagValues,
  type RolloutStrategy,
  type Team,
  type User,
} from '@common';
import {
  FEATURE_FLAG_AUDIT_COLLECTION,
  FEATURE_FLAG_POLICIES_COLLECTION,
  FEATURE_FLAG_STATE_COLLECTION,
  getCols,
  trackMongoOperation,
  type FeatureFlagAuditDocument,
  type FeatureFlagPolicyDocument,
  type FeatureFlagStateDocument,
} from './db/internal';
import { json } from './http';
import { publishFeatureFlagsUpdate } from './featureFlagsRealtime';

const STATE_DOC_ID = 'state' as const;
const CACHE_TTL_MS = 5_000;
const POSITION_STEP = 100;

export type FeatureFlagsSnapshot = {
  basePolicy: BaseFeatureFlagPolicy;
  policies: FeatureFlagPolicy[];
  archivedPolicies: FeatureFlagPolicy[];
  state: FeatureFlagState;
  loadedAt: number;
};

let cachedSnapshot: FeatureFlagsSnapshot | null = null;
let cacheExpiresAt = 0;

export class FeatureFlagError extends Error {
  constructor(message: string, readonly status: number = 400) {
    super(message);
    this.name = 'FeatureFlagError';
  }
}

function toBasePolicy(doc: FeatureFlagPolicyDocument | null | undefined): BaseFeatureFlagPolicy {
  const merged = mergeBaseValues(doc?.values as Record<string, FeatureFlagValue> | undefined);
  return {
    id: BASE_POLICY_ID,
    isBase: true,
    values: merged,
    version: typeof doc?.version === 'number' ? doc.version : 1,
    ...(doc?.updatedAt ? { updatedAt: doc.updatedAt.toISOString() } : {}),
    ...(doc?.updatedByUuid ? { updatedByUuid: doc.updatedByUuid } : {}),
    ...(doc?.updatedByUsername ? { updatedByUsername: doc.updatedByUsername } : {}),
  };
}

function toOverlayPolicy(doc: FeatureFlagPolicyDocument): FeatureFlagPolicy {
  return {
    id: doc.id,
    isBase: false,
    name: doc.name ?? doc.id,
    ...(doc.description ? { description: doc.description } : {}),
    position: typeof doc.position === 'number' ? doc.position : 0,
    enabled: Boolean(doc.enabled),
    archived: Boolean(doc.archived),
    ...(doc.archivedAt ? { archivedAt: doc.archivedAt.toISOString() } : {}),
    ...(doc.archivedByUuid ? { archivedByUuid: doc.archivedByUuid } : {}),
    ...(doc.archivedByUsername ? { archivedByUsername: doc.archivedByUsername } : {}),
    changes: (doc.changes ?? {}) as PartialFeatureFlagValues,
    strategy: (doc.strategy ?? { type: 'instant' }) as RolloutStrategy,
    version: typeof doc.version === 'number' ? doc.version : 1,
    createdAt: (doc.createdAt ?? new Date()).toISOString(),
    createdByUuid: doc.createdByUuid ?? '',
    createdByUsername: doc.createdByUsername ?? '',
    updatedAt: (doc.updatedAt ?? new Date()).toISOString(),
    updatedByUuid: doc.updatedByUuid ?? '',
    updatedByUsername: doc.updatedByUsername ?? '',
  };
}

function toState(doc: FeatureFlagStateDocument | null | undefined): FeatureFlagState {
  return {
    overrideLayerId: typeof doc?.overrideLayerId === 'string' ? doc.overrideLayerId : null,
    ...(doc?.overrideActivatedAt ? { overrideActivatedAt: doc.overrideActivatedAt.toISOString() } : {}),
    ...(doc?.overrideActivatedByUuid ? { overrideActivatedByUuid: doc.overrideActivatedByUuid } : {}),
    ...(doc?.overrideActivatedByUsername ? { overrideActivatedByUsername: doc.overrideActivatedByUsername } : {}),
    stackVersion: typeof doc?.stackVersion === 'number' ? doc.stackVersion : 1,
  };
}

function toAuditEntry(doc: FeatureFlagAuditDocument): FeatureFlagAuditEntry {
  return {
    id: doc.id,
    policyId: doc.policyId,
    ...(doc.policyName ? { policyName: doc.policyName } : {}),
    action: doc.action,
    ...(doc.before !== undefined ? { before: doc.before } : {}),
    ...(doc.after !== undefined ? { after: doc.after } : {}),
    actorUuid: doc.actorUuid,
    actorUsername: doc.actorUsername,
    ...(doc.verificationMethod ? { verificationMethod: doc.verificationMethod } : {}),
    createdAt: doc.createdAt.toISOString(),
  };
}

export function resetFeatureFlagsCacheForTests(): void {
  cachedSnapshot = null;
  cacheExpiresAt = 0;
}

export function setFeatureFlagsSnapshotForTests(
  snapshot: Partial<FeatureFlagsSnapshot>,
  ttlMs = 60_000,
): void {
  cachedSnapshot = {
    basePolicy: snapshot.basePolicy ?? {
      id: BASE_POLICY_ID,
      isBase: true,
      values: getSeedFlagValues(),
      version: 1,
    },
    policies: snapshot.policies ?? [],
    archivedPolicies: snapshot.archivedPolicies ?? [],
    state: snapshot.state ?? { overrideLayerId: null, stackVersion: 1 },
    loadedAt: Date.now(),
  };
  cacheExpiresAt = Date.now() + ttlMs;
}

function setCachedSnapshot(snapshot: FeatureFlagsSnapshot): FeatureFlagsSnapshot {
  cachedSnapshot = snapshot;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return snapshot;
}

export async function getFeatureFlagsSnapshot(
  options: { bypassCache?: boolean } = {},
): Promise<FeatureFlagsSnapshot> {
  if (!options.bypassCache && cachedSnapshot && Date.now() < cacheExpiresAt) {
    return cachedSnapshot;
  }

  const { featureFlagPolicies, featureFlagState } = await getCols();
  trackMongoOperation('find', FEATURE_FLAG_POLICIES_COLLECTION);
  trackMongoOperation('findOne', FEATURE_FLAG_STATE_COLLECTION);

  const [policyDocs, stateDoc] = await Promise.all([
    featureFlagPolicies.find({}).toArray(),
    featureFlagState.findOne({ _id: STATE_DOC_ID }),
  ]);

  const baseDoc = policyDocs.find((d) => d._id === BASE_POLICY_ID || d.isBase);
  const overlays = policyDocs
    .filter((d) => d._id !== BASE_POLICY_ID && !d.isBase)
    .map(toOverlayPolicy)
    .sort((a, b) => a.position - b.position);

  const snapshot: FeatureFlagsSnapshot = {
    basePolicy: toBasePolicy(baseDoc),
    policies: overlays.filter((p) => !p.archived),
    archivedPolicies: overlays.filter((p) => p.archived),
    state: toState(stateDoc),
    loadedAt: Date.now(),
  };

  return setCachedSnapshot(snapshot);
}

async function bumpStackVersion(
  _actor: { uuid: string; username: string },
  extraSet?: Record<string, unknown>,
): Promise<FeatureFlagState> {
  const { featureFlagState } = await getCols();
  const now = new Date();
  trackMongoOperation('findOneAndUpdate', FEATURE_FLAG_STATE_COLLECTION);
  const updated = await featureFlagState.findOneAndUpdate(
    { _id: STATE_DOC_ID },
    {
      $inc: { stackVersion: 1 },
      $set: {
        updatedAt: now,
        ...extraSet,
      },
      $setOnInsert: {
        _id: STATE_DOC_ID,
        ...(extraSet && 'overrideLayerId' in extraSet ? {} : { overrideLayerId: null }),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  return toState(updated ?? { _id: STATE_DOC_ID, overrideLayerId: null, stackVersion: 1 });
}

async function recordAudit(input: {
  policyId: string;
  policyName?: string;
  action: FeatureFlagAuditAction;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  actor: { uuid: string; username: string };
  verificationMethod?: FeatureFlagVerificationMethod;
}): Promise<void> {
  const { featureFlagAudit } = await getCols();
  trackMongoOperation('insertOne', FEATURE_FLAG_AUDIT_COLLECTION);
  await featureFlagAudit.insertOne({
    id: randomUUID(),
    policyId: input.policyId,
    ...(input.policyName ? { policyName: input.policyName } : {}),
    action: input.action,
    ...(input.before !== undefined ? { before: input.before } : {}),
    ...(input.after !== undefined ? { after: input.after } : {}),
    actorUuid: input.actor.uuid,
    actorUsername: input.actor.username,
    ...(input.verificationMethod ? { verificationMethod: input.verificationMethod } : {}),
    createdAt: new Date(),
  });
}

function hasGlobalFlag(changes: PartialFeatureFlagValues): boolean {
  return Object.keys(changes).some((key) => isFeatureFlagKey(key) && FEATURE_FLAG_REGISTRY[key].scope === 'global');
}

export function changesTouchStepUpFlag(changes: PartialFeatureFlagValues): boolean {
  return Object.keys(changes).some((key) => isFeatureFlagKey(key) && FEATURE_FLAG_REGISTRY[key].requiresStepUp);
}

export async function updateBasePolicy(input: {
  values: PartialFeatureFlagValues;
  expectedVersion?: number;
  actor: { uuid: string; username: string };
  verificationMethod?: FeatureFlagVerificationMethod;
}): Promise<FeatureFlagsSnapshot> {
  const validated = validateFeatureFlagChanges(input.values);
  if (!validated.valid) {
    throw new FeatureFlagError('error' in validated ? validated.error : 'Invalid flag values.', 400);
  }
  const updates = validated.normalized;
  if (Object.keys(updates).length === 0) {
    throw new FeatureFlagError('At least one flag value is required.', 400);
  }

  const current = await getFeatureFlagsSnapshot({ bypassCache: true });
  if (input.expectedVersion !== undefined && current.basePolicy.version !== input.expectedVersion) {
    throw new FeatureFlagError('Base Policy has been updated by another staff member. Please reload.', 409);
  }

  const nextValues = {
    ...current.basePolicy.values,
    ...updates,
  } as FeatureFlagValueMap;
  const now = new Date();

  const { featureFlagPolicies } = await getCols();
  trackMongoOperation('findOneAndUpdate', FEATURE_FLAG_POLICIES_COLLECTION);
  await featureFlagPolicies.findOneAndUpdate(
    { _id: BASE_POLICY_ID },
    {
      $set: {
        id: BASE_POLICY_ID,
        isBase: true,
        values: nextValues,
        updatedAt: now,
        updatedByUuid: input.actor.uuid,
        updatedByUsername: input.actor.username,
      },
      $inc: { version: 1 },
      $setOnInsert: {
        _id: BASE_POLICY_ID,
        createdAt: now,
        createdByUuid: input.actor.uuid,
        createdByUsername: input.actor.username,
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  const state = await bumpStackVersion(input.actor);
  await recordAudit({
    policyId: BASE_POLICY_ID,
    policyName: 'Base Policy',
    action: 'base_update',
    before: Object.fromEntries(
      Object.keys(updates).map((k) => [k, current.basePolicy.values[k as FeatureFlagKey]]),
    ),
    after: updates as Record<string, unknown>,
    actor: input.actor,
    verificationMethod: input.verificationMethod,
  });

  const refreshed = await getFeatureFlagsSnapshot({ bypassCache: true });
  publishFeatureFlagsUpdate({
    type: 'feature_flags.updated',
    scope: hasGlobalFlag(updates) ? 'global' : 'full',
    stackVersion: state.stackVersion,
  });
  return refreshed;
}

export async function createPolicy(input: {
  name: string;
  description?: string;
  position?: number;
  enabled?: boolean;
  changes: PartialFeatureFlagValues;
  strategy: RolloutStrategy;
  actor: { uuid: string; username: string };
  verificationMethod?: FeatureFlagVerificationMethod;
}): Promise<{ policy: FeatureFlagPolicy; snapshot: FeatureFlagsSnapshot }> {
  const name = input.name.trim();
  if (!name || name.length > 120) {
    throw new FeatureFlagError('Policy name must be between 1 and 120 characters.', 400);
  }
  const validatedChanges = validateFeatureFlagChanges(input.changes);
  if (!validatedChanges.valid) {
    throw new FeatureFlagError('error' in validatedChanges ? validatedChanges.error : 'Invalid flag changes.', 400);
  }
  if (Object.keys(validatedChanges.normalized).length === 0) {
    throw new FeatureFlagError('A policy must override at least one feature flag.', 400);
  }
  const strategyCheck = validatePolicyStrategyForChanges(input.strategy, validatedChanges.normalized);
  if (!strategyCheck.valid) {
    throw new FeatureFlagError('error' in strategyCheck ? strategyCheck.error : 'Invalid strategy.', 400);
  }

  const current = await getFeatureFlagsSnapshot({ bypassCache: true });
  const maxPos = current.policies.reduce((max, p) => Math.max(max, p.position), 0);
  const position = typeof input.position === 'number' && Number.isFinite(input.position)
    ? input.position
    : maxPos + POSITION_STEP;

  const now = new Date();
  const id = randomUUID();
  const enabled = Boolean(input.enabled);
  const doc: FeatureFlagPolicyDocument = {
    _id: id,
    id,
    isBase: false,
    name,
    ...(input.description?.trim() ? { description: input.description.trim().slice(0, 500) } : {}),
    position,
    enabled,
    archived: false,
    changes: validatedChanges.normalized,
    strategy: input.strategy,
    version: 1,
    createdAt: now,
    createdByUuid: input.actor.uuid,
    createdByUsername: input.actor.username,
    updatedAt: now,
    updatedByUuid: input.actor.uuid,
    updatedByUsername: input.actor.username,
  };

  const { featureFlagPolicies } = await getCols();
  trackMongoOperation('insertOne', FEATURE_FLAG_POLICIES_COLLECTION);
  await featureFlagPolicies.insertOne(doc);

  const state = await bumpStackVersion(input.actor);
  await recordAudit({
    policyId: id,
    policyName: name,
    action: 'create',
    before: null,
    after: {
      name,
      enabled,
      position,
      changes: validatedChanges.normalized,
      strategy: input.strategy,
    },
    actor: input.actor,
    verificationMethod: input.verificationMethod,
  });

  const snapshot = await getFeatureFlagsSnapshot({ bypassCache: true });
  publishFeatureFlagsUpdate({
    type: 'feature_flags.updated',
    scope: enabled && hasGlobalFlag(validatedChanges.normalized) ? 'global' : 'full',
    stackVersion: state.stackVersion,
  });
  return { policy: toOverlayPolicy(doc), snapshot };
}

export async function updatePolicy(input: {
  id: string;
  name?: string;
  description?: string;
  position?: number;
  enabled?: boolean;
  changes?: PartialFeatureFlagValues;
  strategy?: RolloutStrategy;
  expectedVersion?: number;
  actor: { uuid: string; username: string };
  verificationMethod?: FeatureFlagVerificationMethod;
}): Promise<{ policy: FeatureFlagPolicy; snapshot: FeatureFlagsSnapshot }> {
  if (input.id === BASE_POLICY_ID) {
    throw new FeatureFlagError('Use the Base Policy update endpoint to edit Base Policy.', 400);
  }

  const current = await getFeatureFlagsSnapshot({ bypassCache: true });
  const existing = [...current.policies, ...current.archivedPolicies].find((p) => p.id === input.id);
  if (!existing) {
    throw new FeatureFlagError('Policy not found.', 404);
  }
  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new FeatureFlagError('Policy has been updated by another staff member. Please reload.', 409);
  }

  const nextName = input.name !== undefined ? input.name.trim() : existing.name;
  if (!nextName || nextName.length > 120) {
    throw new FeatureFlagError('Policy name must be between 1 and 120 characters.', 400);
  }

  let nextChanges = existing.changes;
  if (input.changes !== undefined) {
    const validatedChanges = validateFeatureFlagChanges(input.changes);
    if (!validatedChanges.valid) {
      throw new FeatureFlagError('error' in validatedChanges ? validatedChanges.error : 'Invalid flag changes.', 400);
    }
    if (Object.keys(validatedChanges.normalized).length === 0) {
      throw new FeatureFlagError('A policy must override at least one feature flag.', 400);
    }
    nextChanges = validatedChanges.normalized;
  }

  const nextStrategy = input.strategy ?? existing.strategy;
  const strategyCheck = validatePolicyStrategyForChanges(nextStrategy, nextChanges);
  if (!strategyCheck.valid) {
    throw new FeatureFlagError('error' in strategyCheck ? strategyCheck.error : 'Invalid strategy.', 400);
  }

  const nextEnabled = input.enabled ?? existing.enabled;
  const nextPosition = typeof input.position === 'number' && Number.isFinite(input.position)
    ? input.position
    : existing.position;
  const now = new Date();

  const setFields: Record<string, unknown> = {
    name: nextName,
    position: nextPosition,
    enabled: nextEnabled,
    changes: nextChanges,
    strategy: nextStrategy,
    updatedAt: now,
    updatedByUuid: input.actor.uuid,
    updatedByUsername: input.actor.username,
  };
  if (input.description !== undefined) {
    setFields.description = input.description.trim().slice(0, 500);
  }

  const { featureFlagPolicies } = await getCols();
  trackMongoOperation('findOneAndUpdate', FEATURE_FLAG_POLICIES_COLLECTION);
  const updatedDoc = await featureFlagPolicies.findOneAndUpdate(
    { _id: input.id, isBase: false },
    { $set: setFields, $inc: { version: 1 } },
    { returnDocument: 'after' },
  );
  if (!updatedDoc) {
    throw new FeatureFlagError('Policy not found.', 404);
  }

  const action: FeatureFlagAuditAction = input.enabled !== undefined && input.enabled !== existing.enabled
    ? (input.enabled ? 'enable' : 'disable')
    : 'update';

  const state = await bumpStackVersion(input.actor);
  await recordAudit({
    policyId: existing.id,
    policyName: nextName,
    action,
    before: {
      name: existing.name,
      enabled: existing.enabled,
      position: existing.position,
      changes: existing.changes,
      strategy: existing.strategy,
    },
    after: {
      name: nextName,
      enabled: nextEnabled,
      position: nextPosition,
      changes: nextChanges,
      strategy: nextStrategy,
    },
    actor: input.actor,
    verificationMethod: input.verificationMethod,
  });

  const snapshot = await getFeatureFlagsSnapshot({ bypassCache: true });
  publishFeatureFlagsUpdate({
    type: 'feature_flags.updated',
    scope: hasGlobalFlag(existing.changes) || hasGlobalFlag(nextChanges) ? 'global' : 'full',
    stackVersion: state.stackVersion,
  });
  return { policy: toOverlayPolicy(updatedDoc), snapshot };
}

export async function advancePolicyStage(input: {
  id: string;
  direction: 'forward' | 'back';
  actor: { uuid: string; username: string };
}): Promise<{ policy: FeatureFlagPolicy; snapshot: FeatureFlagsSnapshot }> {
  const current = await getFeatureFlagsSnapshot({ bypassCache: true });
  const existing = current.policies.find((p) => p.id === input.id);
  if (!existing) {
    throw new FeatureFlagError('Active policy not found.', 404);
  }
  if (
    (existing.strategy.type !== 'descending_value' && existing.strategy.type !== 'ascending_value')
    || existing.strategy.config.mode !== 'manual'
  ) {
    throw new FeatureFlagError('Only manual descending/ascending value policies can be stepped.', 400);
  }

  const ordered = getOrderedTiersForStrategy(existing.strategy.type, existing.strategy.config.stopAtTier);
  const currentStage = Math.max(0, Math.min(ordered.length, Math.floor(existing.strategy.config.currentStage ?? 0)));
  const nextStage = input.direction === 'forward'
    ? Math.min(ordered.length, currentStage + 1)
    : Math.max(0, currentStage - 1);

  const nextStrategy: RolloutStrategy = {
    ...existing.strategy,
    config: {
      ...existing.strategy.config,
      currentStage: nextStage,
    },
  };
  const now = new Date();

  const { featureFlagPolicies } = await getCols();
  trackMongoOperation('findOneAndUpdate', FEATURE_FLAG_POLICIES_COLLECTION);
  const updatedDoc = await featureFlagPolicies.findOneAndUpdate(
    { _id: input.id, isBase: false },
    {
      $set: {
        strategy: nextStrategy,
        updatedAt: now,
        updatedByUuid: input.actor.uuid,
        updatedByUsername: input.actor.username,
      },
      $inc: { version: 1 },
    },
    { returnDocument: 'after' },
  );
  if (!updatedDoc) {
    throw new FeatureFlagError('Policy not found.', 404);
  }

  const state = await bumpStackVersion(input.actor);
  await recordAudit({
    policyId: existing.id,
    policyName: existing.name,
    action: 'advance_stage',
    before: { currentStage },
    after: { currentStage: nextStage, direction: input.direction },
    actor: input.actor,
  });

  const snapshot = await getFeatureFlagsSnapshot({ bypassCache: true });
  publishFeatureFlagsUpdate({
    type: 'feature_flags.updated',
    scope: 'full',
    stackVersion: state.stackVersion,
  });
  return { policy: toOverlayPolicy(updatedDoc), snapshot };
}

export async function setPolicyArchived(input: {
  id: string;
  archived: boolean;
  actor: { uuid: string; username: string };
  verificationMethod?: FeatureFlagVerificationMethod;
}): Promise<{ policy: FeatureFlagPolicy; snapshot: FeatureFlagsSnapshot }> {
  if (input.id === BASE_POLICY_ID) {
    throw new FeatureFlagError('Base Policy cannot be archived or deleted.', 400);
  }

  const current = await getFeatureFlagsSnapshot({ bypassCache: true });
  const existing = [...current.policies, ...current.archivedPolicies].find((p) => p.id === input.id);
  if (!existing) {
    throw new FeatureFlagError('Policy not found.', 404);
  }

  const now = new Date();
  const { featureFlagPolicies } = await getCols();
  trackMongoOperation('findOneAndUpdate', FEATURE_FLAG_POLICIES_COLLECTION);
  const setFields: Record<string, unknown> = {
    archived: input.archived,
    ...(input.archived ? { enabled: false, archivedAt: now, archivedByUuid: input.actor.uuid, archivedByUsername: input.actor.username } : {}),
    updatedAt: now,
    updatedByUuid: input.actor.uuid,
    updatedByUsername: input.actor.username,
  };
  const unsetFields: Record<string, '' | 1 | true> = input.archived
    ? {}
    : { archivedAt: '', archivedByUuid: '', archivedByUsername: '' };

  const updatedDoc = await featureFlagPolicies.findOneAndUpdate(
    { _id: input.id, isBase: false },
    {
      $set: setFields,
      ...(Object.keys(unsetFields).length > 0 ? { $unset: unsetFields } : {}),
      $inc: { version: 1 },
    },
    { returnDocument: 'after' },
  );
  if (!updatedDoc) {
    throw new FeatureFlagError('Policy not found.', 404);
  }

  // If the archived policy was the active override, clear the override safely.
  const clearOverride = input.archived && current.state.overrideLayerId === input.id;
  const state = await bumpStackVersion(
    input.actor,
    clearOverride ? { overrideLayerId: null, overrideActivatedAt: null, overrideActivatedByUuid: null, overrideActivatedByUsername: null } : undefined,
  );

  await recordAudit({
    policyId: existing.id,
    policyName: existing.name,
    action: input.archived ? 'archive' : 'restore',
    before: { archived: existing.archived, enabled: existing.enabled },
    after: { archived: input.archived, enabled: input.archived ? false : existing.enabled },
    actor: input.actor,
    verificationMethod: input.verificationMethod,
  });

  const snapshot = await getFeatureFlagsSnapshot({ bypassCache: true });
  publishFeatureFlagsUpdate({
    type: 'feature_flags.updated',
    scope: hasGlobalFlag(existing.changes) ? 'global' : 'full',
    stackVersion: state.stackVersion,
  });
  return { policy: toOverlayPolicy(updatedDoc), snapshot };
}

export async function reorderPolicies(input: {
  orderedPolicyIds: string[];
  expectedStackVersion: number;
  actor: { uuid: string; username: string };
  verificationMethod?: FeatureFlagVerificationMethod;
}): Promise<FeatureFlagsSnapshot> {
  const current = await getFeatureFlagsSnapshot({ bypassCache: true });
  if (current.state.stackVersion !== input.expectedStackVersion) {
    throw new FeatureFlagError('Policy stack changed concurrently. Please reload and try again.', 409);
  }

  const activeIds = current.policies.map((p) => p.id);
  const uniqueRequested = [...new Set(input.orderedPolicyIds)];
  if (
    uniqueRequested.length !== activeIds.length
    || !activeIds.every((id) => uniqueRequested.includes(id))
  ) {
    throw new FeatureFlagError('orderedPolicyIds must contain every non-archived policy ID exactly once.', 400);
  }

  const { featureFlagPolicies } = await getCols();
  const now = new Date();
  await Promise.all(
    uniqueRequested.map((id, index) => {
      trackMongoOperation('updateOne', FEATURE_FLAG_POLICIES_COLLECTION);
      return featureFlagPolicies.updateOne(
        { _id: id, isBase: false },
        {
          $set: {
            position: (index + 1) * POSITION_STEP,
            updatedAt: now,
            updatedByUuid: input.actor.uuid,
            updatedByUsername: input.actor.username,
          },
          $inc: { version: 1 },
        },
      );
    }),
  );

  const state = await bumpStackVersion(input.actor);
  await recordAudit({
    policyId: 'stack',
    policyName: 'Policy Stack',
    action: 'reorder',
    before: { orderedPolicyIds: activeIds },
    after: { orderedPolicyIds: uniqueRequested },
    actor: input.actor,
    verificationMethod: input.verificationMethod,
  });

  const snapshot = await getFeatureFlagsSnapshot({ bypassCache: true });
  publishFeatureFlagsUpdate({
    type: 'feature_flags.updated',
    scope: 'global',
    stackVersion: state.stackVersion,
  });
  return snapshot;
}

export async function setOverrideLayer(input: {
  layerId: string | null;
  actor: { uuid: string; username: string };
  verificationMethod?: FeatureFlagVerificationMethod;
}): Promise<FeatureFlagsSnapshot> {
  const current = await getFeatureFlagsSnapshot({ bypassCache: true });
  let targetName = 'None';

  if (input.layerId !== null) {
    if (input.layerId === BASE_POLICY_ID) {
      targetName = 'Base Policy';
    } else {
      const target = current.policies.find((p) => p.id === input.layerId);
      if (!target) {
        throw new FeatureFlagError('Target policy not found or is archived.', 404);
      }
      targetName = target.name;
    }
  }

  const now = new Date();
  const state = await bumpStackVersion(input.actor, input.layerId
    ? {
      overrideLayerId: input.layerId,
      overrideActivatedAt: now,
      overrideActivatedByUuid: input.actor.uuid,
      overrideActivatedByUsername: input.actor.username,
    }
    : {
      overrideLayerId: null,
      overrideActivatedAt: null,
      overrideActivatedByUuid: null,
      overrideActivatedByUsername: null,
    });

  await recordAudit({
    policyId: input.layerId ?? current.state.overrideLayerId ?? BASE_POLICY_ID,
    policyName: targetName,
    action: input.layerId ? 'override_enable' : 'override_disable',
    before: { overrideLayerId: current.state.overrideLayerId },
    after: { overrideLayerId: input.layerId },
    actor: input.actor,
    verificationMethod: input.verificationMethod,
  });

  const snapshot = await getFeatureFlagsSnapshot({ bypassCache: true });
  publishFeatureFlagsUpdate({
    type: 'feature_flags.updated',
    scope: 'global',
    stackVersion: state.stackVersion,
  });
  return snapshot;
}

export async function listFeatureFlagAudit(query: {
  page?: number;
  limit?: number;
  policyId?: string;
} = {}): Promise<FeatureFlagAuditPayload> {
  const { featureFlagAudit } = await getCols();
  const limit = Math.min(100, Math.max(1, Math.floor(query.limit ?? 25)));
  const requestedPage = Math.max(1, Math.floor(query.page ?? 1));
  const filter: Record<string, unknown> = {};
  if (query.policyId?.trim()) {
    filter.policyId = query.policyId.trim();
  }

  trackMongoOperation('countDocuments', FEATURE_FLAG_AUDIT_COLLECTION);
  const total = await featureFlagAudit.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const skip = (page - 1) * limit;

  trackMongoOperation('find', FEATURE_FLAG_AUDIT_COLLECTION);
  const docs = await featureFlagAudit
    .find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();

  return {
    entries: docs.map(toAuditEntry),
    total,
    page,
    limit,
    totalPages,
  };
}

export async function evaluateFlagsForContext(
  context: FeatureFlagEvaluationContext,
  options: { bypassCache?: boolean } = {},
): Promise<FeatureFlagEvaluationResult & { stackVersion: number }> {
  const snapshot = await getFeatureFlagsSnapshot(options);
  const result = evaluateFeatureFlags({
    basePolicy: snapshot.basePolicy,
    policies: snapshot.policies,
    overrideLayerId: snapshot.state.overrideLayerId,
    context,
    now: context.now ?? new Date(),
  });
  return {
    ...result,
    stackVersion: snapshot.state.stackVersion,
  };
}

export function pickClientFlags(
  flags: FeatureFlagValueMap,
  scope: 'global' | 'full',
): Partial<FeatureFlagValueMap> {
  const allowedKeys = scope === 'global'
    ? new Set(getGlobalFlagKeys().filter((k) => FEATURE_FLAG_REGISTRY[k].clientExposed))
    : new Set(getClientExposedFlagKeys());
  const out: Record<string, FeatureFlagValue> = {};
  for (const key of allowedKeys) {
    out[key] = flags[key];
  }
  return out as Partial<FeatureFlagValueMap>;
}

export async function getGlobalFeatureFlags(): Promise<{
  flags: FeatureFlagValueMap;
  stackVersion: number;
}> {
  return evaluateFlagsForContext({ scope: 'global' });
}

export function buildTeamEvaluationContext(
  team: Pick<Team, 'id' | 'tier' | 'createdAt' | 'subscriptionStatus' | 'credits' | 'seats'> | null | undefined,
): FeatureFlagEvaluationContext['team'] {
  if (!team) return undefined;
  return {
    id: team.id,
    planTier: team.tier ?? 'free',
    ...(team.seats !== undefined ? { seatCount: team.seats } : {}),
    ...(team.createdAt ? { createdAt: team.createdAt } : {}),
    ...(team.subscriptionStatus ? { subscriptionStatus: team.subscriptionStatus } : { subscriptionStatus: 'free' }),
    ...(team.credits ? { availableCredits: Math.max(0, (team.credits.additional ?? 0) - (team.credits.onHold ?? 0)) } : {}),
  };
}

export function buildUserEvaluationContext(
  user: Pick<User, 'uuid' | 'role' | 'createdAt'> | null | undefined,
): FeatureFlagEvaluationContext['user'] {
  if (!user) return undefined;
  return {
    uuid: user.uuid,
    role: user.role,
    ...(user.createdAt ? { createdAt: user.createdAt } : {}),
  };
}

export async function getTeamFeatureFlags(
  team: Pick<Team, 'id' | 'tier' | 'createdAt' | 'subscriptionStatus' | 'credits' | 'seats'> | null | undefined,
  user?: Pick<User, 'uuid' | 'role' | 'createdAt'> | null,
): Promise<FeatureFlagValueMap> {
  const result = await evaluateFlagsForContext({
    scope: 'full',
    team: buildTeamEvaluationContext(team),
    user: buildUserEvaluationContext(user),
  });
  return result.flags;
}

export async function getFeatureFlagValue<K extends FeatureFlagKey>(
  key: K,
  context: {
    user?: Pick<User, 'uuid' | 'role' | 'createdAt'> | null;
    team?: Pick<Team, 'id' | 'tier' | 'createdAt' | 'subscriptionStatus' | 'credits' | 'seats'> | null;
  } = {},
): Promise<FeatureFlagValueMap[K]> {
  const isGlobal = FEATURE_FLAG_REGISTRY[key].scope === 'global';
  const result = await evaluateFlagsForContext({
    scope: isGlobal ? 'global' : 'full',
    user: buildUserEvaluationContext(context.user),
    team: buildTeamEvaluationContext(context.team),
  });
  return result.flags[key];
}

export async function isFeatureFlagEnabled(
  key: FeatureFlagKey,
  context: {
    user?: Pick<User, 'uuid' | 'role' | 'createdAt'> | null;
    team?: Pick<Team, 'id' | 'tier' | 'createdAt' | 'subscriptionStatus' | 'credits' | 'seats'> | null;
  } = {},
): Promise<boolean> {
  const value = await getFeatureFlagValue(key, context);
  return Boolean(value);
}

export function serviceSuspendedResponse(): Response {
  return json(
    {
      error: 'Service is temporarily suspended for maintenance.',
      serviceSuspended: true,
    },
    503,
  );
}

export function featureFlagDisabledResponse(key: FeatureFlagKey): Response {
  const def = FEATURE_FLAG_REGISTRY[key];
  return json(
    {
      error: `${def.title} is currently disabled.`,
      flagDisabled: key,
    },
    503,
  );
}
