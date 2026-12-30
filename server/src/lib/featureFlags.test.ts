import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { BASE_POLICY_ID, getSeedFlagValues, type FeatureFlagPolicy } from '@common';

type Doc = Record<string, unknown>;

const policyStore = new Map<string, Doc>();
const stateStore = new Map<string, Doc>();
const auditStore: Doc[] = [];

function makePoliciesCol() {
  return {
    find: () => ({
      toArray: async () => [...policyStore.values()].map((d) => ({ ...d })),
    }),
    insertOne: async (doc: Doc) => {
      policyStore.set(String(doc._id), { ...doc });
      return { insertedId: doc._id };
    },
    updateOne: async (filter: Doc, update: { $set?: Doc; $inc?: Doc }) => {
      const existing = policyStore.get(String(filter._id));
      if (!existing) return { matchedCount: 0, modifiedCount: 0 };
      const next: Doc = { ...existing, ...(update.$set ?? {}) };
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          next[k] = Number(next[k] ?? 0) + Number(v);
        }
      }
      policyStore.set(String(filter._id), next);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    findOneAndUpdate: async (
      filter: Doc,
      update: { $set?: Doc; $unset?: Doc; $inc?: Doc; $setOnInsert?: Doc },
      opts?: { upsert?: boolean },
    ) => {
      const key = String(filter._id);
      let existing = policyStore.get(key);
      if (!existing) {
        if (!opts?.upsert) return null;
        existing = { ...(update.$setOnInsert ?? {}), _id: key, version: 0 };
      }
      const next: Doc = { ...existing, ...(update.$set ?? {}) };
      if (update.$unset) {
        for (const k of Object.keys(update.$unset)) delete next[k];
      }
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          next[k] = Number(next[k] ?? 0) + Number(v);
        }
      }
      policyStore.set(key, next);
      return { ...next };
    },
  };
}

function makeStateCol() {
  return {
    findOne: async (filter: Doc) => {
      const doc = stateStore.get(String(filter._id));
      return doc ? { ...doc } : null;
    },
    findOneAndUpdate: async (
      filter: Doc,
      update: { $set?: Doc; $inc?: Doc; $setOnInsert?: Doc },
      opts?: { upsert?: boolean },
    ) => {
      const key = String(filter._id);
      let existing = stateStore.get(key);
      if (!existing) {
        if (!opts?.upsert) return null;
        existing = { ...(update.$setOnInsert ?? {}), _id: key, stackVersion: 1 };
      }
      const next: Doc = { ...existing, ...(update.$set ?? {}) };
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          next[k] = Number(next[k] ?? 0) + Number(v);
        }
      }
      stateStore.set(key, next);
      return { ...next };
    },
  };
}

function makeAuditCol() {
  return {
    insertOne: async (doc: Doc) => {
      auditStore.push({ ...doc });
      return { insertedId: doc.id };
    },
    countDocuments: async (filter: Doc) => auditStore.filter((d) => !filter.policyId || d.policyId === filter.policyId).length,
    find: (filter: Doc) => ({
      sort: () => ({
        skip: (s: number) => ({
          limit: (l: number) => ({
            toArray: async () => auditStore
              .filter((d) => !filter.policyId || d.policyId === filter.policyId)
              .slice()
              .reverse()
              .slice(s, s + l),
          }),
        }),
      }),
    }),
  };
}

mock.module('./db/internal', () => ({
  FEATURE_FLAG_POLICIES_COLLECTION: 'feature_flag_policies',
  FEATURE_FLAG_STATE_COLLECTION: 'feature_flag_state',
  FEATURE_FLAG_AUDIT_COLLECTION: 'feature_flag_audit',
  trackMongoOperation: () => {},
  getCols: async () => ({
    featureFlagPolicies: makePoliciesCol(),
    featureFlagState: makeStateCol(),
    featureFlagAudit: makeAuditCol(),
  }),
}));

const {
  advancePolicyStage,
  createPolicy,
  evaluateFlagsForContext,
  FeatureFlagError,
  getFeatureFlagsSnapshot,
  listFeatureFlagAudit,
  reorderPolicies,
  resetFeatureFlagsCacheForTests,
  setOverrideLayer,
  setPolicyArchived,
  updateBasePolicy,
} = await import('./featureFlags');
const { subscribeToFeatureFlagUpdates } = await import('./featureFlagsRealtime');

const actor = { uuid: 'staff-1', username: 'alice' };

describe('featureFlags server service', () => {
  beforeEach(() => {
    policyStore.clear();
    stateStore.clear();
    auditStore.length = 0;
    resetFeatureFlagsCacheForTests();
  });

  test('edits Base Policy defaults and blocks archiving Base Policy', async () => {
    const snap = await updateBasePolicy({
      values: { 'iris.enabled': false, 'queries.maxRows': 1500 },
      actor,
      verificationMethod: 'passkey',
    });

    expect(snap.basePolicy.values['iris.enabled']).toBe(false);
    expect(snap.basePolicy.values['queries.maxRows']).toBe(1500);
    expect(snap.basePolicy.values['queries.enabled']).toBe(getSeedFlagValues()['queries.enabled']);

    await expect(
      setPolicyArchived({ id: BASE_POLICY_ID, archived: true, actor }),
    ).rejects.toThrow(FeatureFlagError);
  });

  test('creates, reorders (with optimistic concurrency), advances manual stage, and audits', async () => {
    const events: string[] = [];
    const unsub = subscribeToFeatureFlagUpdates((ev) => events.push(`${ev.scope}:${ev.stackVersion}`));

    const first = await createPolicy({
      name: 'Manual Descending',
      enabled: true,
      changes: { 'iris.maxVariant': 'lite' },
      strategy: { type: 'descending_value', config: { mode: 'manual', currentStage: 1 } },
      actor,
    });
    const second = await createPolicy({
      name: 'Second Policy',
      enabled: true,
      changes: { 'iris.maxVariant': 'standard' },
      strategy: { type: 'instant' },
      actor,
    });

    const evalBefore = await evaluateFlagsForContext({
      scope: 'full',
      team: { id: 't-1', planTier: 'business' },
    });
    expect(evalBefore.flags['iris.maxVariant']).toBe('standard');

    // Reorder so Manual Descending is on top
    const reordered = await reorderPolicies({
      orderedPolicyIds: [second.policy.id, first.policy.id],
      expectedStackVersion: second.snapshot.state.stackVersion,
      actor,
    });
    const evalAfter = await evaluateFlagsForContext({
      scope: 'full',
      team: { id: 't-1', planTier: 'business' },
    });
    expect(evalAfter.flags['iris.maxVariant']).toBe('lite');

    // Stale reorder fails with 409
    await expect(
      reorderPolicies({
        orderedPolicyIds: [first.policy.id, second.policy.id],
        expectedStackVersion: 1,
        actor,
      }),
    ).rejects.toMatchObject({ status: 409 });

    // Advance manual stage from 1 -> 2 (business + pro)
    const stepped = await advancePolicyStage({
      id: first.policy.id,
      direction: 'forward',
      actor,
    });
    expect((stepped.policy as FeatureFlagPolicy).strategy).toMatchObject({
      type: 'descending_value',
      config: { mode: 'manual', currentStage: 2 },
    });

    const audit = await listFeatureFlagAudit({ page: 1, limit: 10 });
    expect(audit.total).toBeGreaterThanOrEqual(4);
    expect(events.length).toBeGreaterThanOrEqual(4);
    expect(reordered.policies[1]?.id).toBe(first.policy.id);
    unsub();
  });

  test('override toggle rules over all other layers and clears cleanly on archive', async () => {
    const p1 = await createPolicy({
      name: 'Always Disable Queries',
      enabled: true,
      changes: { 'queries.enabled': false },
      strategy: { type: 'instant' },
      actor,
    });
    const p2 = await createPolicy({
      name: 'Disable Iris Override',
      enabled: false,
      changes: { 'iris.enabled': false },
      strategy: { type: 'tier_filter', tiers: ['business'], mode: 'include' },
      actor,
    });

    await setOverrideLayer({ layerId: p2.policy.id, actor, verificationMethod: 'passkey' });
    const evalOverridden = await evaluateFlagsForContext({
      scope: 'full',
      team: { id: 'free-1', planTier: 'free' },
    });
    expect(evalOverridden.overrideActive).toBe(p2.policy.id);
    expect(evalOverridden.flags['iris.enabled']).toBe(false);
    expect(evalOverridden.flags['queries.enabled']).toBe(true);

    // Archiving the active override layer clears override safely
    await setPolicyArchived({ id: p2.policy.id, archived: true, actor });
    const snap = await getFeatureFlagsSnapshot();
    expect(snap.state.overrideLayerId).toBeNull();
    expect(snap.archivedPolicies.map((p) => p.id)).toContain(p2.policy.id);

    // Base policy override ignores p1
    await setOverrideLayer({ layerId: BASE_POLICY_ID, actor, verificationMethod: 'email' });
    const evalBase = await evaluateFlagsForContext({
      scope: 'full',
      team: { id: 'free-1', planTier: 'free' },
    });
    expect(evalBase.overrideActive).toBe(BASE_POLICY_ID);
    expect(evalBase.flags['queries.enabled']).toBe(true);
    expect(p1.policy.id).toBeTruthy();
  });
});
