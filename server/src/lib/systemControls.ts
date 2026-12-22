import {
  DEFAULT_SYSTEM_CONTROLS,
  type SystemControlKey,
  type SystemControls,
} from '@common';
import { getCols, trackMongoOperation, SYSTEM_CONTROLS_COLLECTION, type SystemControlsDocument } from './db/internal';
import { json } from './http';

const CONTROL_DOC_ID = 'global' as const;
const CACHE_TTL_MS = 5_000;

let cachedControls: SystemControls | null = null;
let cacheExpiresAt = 0;

function toSystemControls(doc: Partial<SystemControlsDocument> | null): SystemControls {
  return {
    globalSignUpsEnabled: typeof doc?.globalSignUpsEnabled === 'boolean'
      ? doc.globalSignUpsEnabled
      : DEFAULT_SYSTEM_CONTROLS.globalSignUpsEnabled,
    irisEnabled: typeof doc?.irisEnabled === 'boolean'
      ? doc.irisEnabled
      : DEFAULT_SYSTEM_CONTROLS.irisEnabled,
    queriesEnabled: typeof doc?.queriesEnabled === 'boolean'
      ? doc.queriesEnabled
      : DEFAULT_SYSTEM_CONTROLS.queriesEnabled,
    automationsEnabled: typeof doc?.automationsEnabled === 'boolean'
      ? doc.automationsEnabled
      : DEFAULT_SYSTEM_CONTROLS.automationsEnabled,
    globalServiceSuspension: typeof doc?.globalServiceSuspension === 'boolean'
      ? doc.globalServiceSuspension
      : DEFAULT_SYSTEM_CONTROLS.globalServiceSuspension,
    ...(doc?.updatedAt ? { updatedAt: doc.updatedAt.toISOString() } : {}),
    ...(doc?.updatedByUuid ? { updatedByUuid: doc.updatedByUuid } : {}),
    ...(doc?.updatedByUsername ? { updatedByUsername: doc.updatedByUsername } : {}),
  };
}

export function resetSystemControlsCacheForTests(): void {
  cachedControls = null;
  cacheExpiresAt = 0;
}

export function setSystemControlsCacheForTests(controls: SystemControls, ttlMs = 60_000): void {
  cachedControls = { ...controls };
  cacheExpiresAt = Date.now() + ttlMs;
}

export async function getSystemControls(options: { bypassCache?: boolean } = {}): Promise<SystemControls> {
  if (!options.bypassCache && cachedControls && Date.now() < cacheExpiresAt) {
    return { ...cachedControls };
  }

  const { systemControls } = await getCols();
  trackMongoOperation('findOne', SYSTEM_CONTROLS_COLLECTION);
  const doc = await systemControls.findOne({ _id: CONTROL_DOC_ID });
  const normalized = toSystemControls(doc);
  cachedControls = normalized;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return { ...normalized };
}

export async function updateSystemControl(input: {
  key: SystemControlKey;
  enabled: boolean;
  updatedByUuid: string;
  updatedByUsername: string;
}): Promise<SystemControls> {
  const { systemControls } = await getCols();
  const now = new Date();
  trackMongoOperation('findOneAndUpdate', SYSTEM_CONTROLS_COLLECTION);
  const doc = await systemControls.findOneAndUpdate(
    { _id: CONTROL_DOC_ID },
    {
      $set: {
        [input.key]: input.enabled,
        updatedAt: now,
        updatedByUuid: input.updatedByUuid,
        updatedByUsername: input.updatedByUsername,
      },
      $setOnInsert: {
        _id: CONTROL_DOC_ID,
        ...Object.fromEntries(
          Object.entries(DEFAULT_SYSTEM_CONTROLS).filter(([key]) => key !== input.key),
        ),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  const normalized = toSystemControls(doc ?? {
    ...(cachedControls ?? DEFAULT_SYSTEM_CONTROLS),
    [input.key]: input.enabled,
    updatedAt: now,
    updatedByUuid: input.updatedByUuid,
    updatedByUsername: input.updatedByUsername,
  });
  cachedControls = normalized;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return { ...normalized };
}

export async function isGlobalSignUpsEnabled(): Promise<boolean> {
  return (await getSystemControls()).globalSignUpsEnabled;
}

export async function isIrisEnabled(): Promise<boolean> {
  return (await getSystemControls()).irisEnabled;
}

export async function isQueriesEnabled(): Promise<boolean> {
  return (await getSystemControls()).queriesEnabled;
}

export async function isAutomationsEnabled(): Promise<boolean> {
  return (await getSystemControls()).automationsEnabled;
}

export async function isGlobalServiceSuspended(): Promise<boolean> {
  return (await getSystemControls()).globalServiceSuspension;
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

export type DisabledControlFeature = 'sign_ups' | 'iris' | 'queries' | 'automations';

const DISABLED_MESSAGES: Record<DisabledControlFeature, string> = {
  sign_ups: 'New sign-ups are currently disabled.',
  iris: 'Iris is currently disabled.',
  queries: 'Queries are currently disabled.',
  automations: 'Automations, alerts, and integrations are currently disabled.',
};

export function featureDisabledResponse(feature: DisabledControlFeature): Response {
  return json(
    {
      error: DISABLED_MESSAGES[feature],
      controlDisabled: feature,
    },
    503,
  );
}
