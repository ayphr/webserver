import { randomBytes } from 'node:crypto';
import { hashToken } from './tokens';
import type { ChillOAuthScope, ChillSave } from './db/internal';

export const CHILL_OAUTH_CLIENT_ID = 'chill';
export const CHILL_OAUTH_SCOPES = ['chill.save.read', 'chill.save.write'] as const satisfies readonly ChillOAuthScope[];
export const CHILL_AUTHORIZATION_REQUEST_TTL_MS = 10 * 60 * 1000;
export const CHILL_AUTHORIZATION_CODE_TTL_MS = 60 * 1000;
export const CHILL_ACCESS_TOKEN_TTL_SECONDS = 60 * 60;

const CHILL_SCOPE_SET = new Set<string>(CHILL_OAUTH_SCOPES);
const AUTHORIZATION_PARAMETER_NAMES = new Set([
  'response_type',
  'client_id',
  'redirect_uri',
  'scope',
  'state',
  'code_challenge',
  'code_challenge_method',
]);
const SAVE_KEYS = [
  'schemaVersion',
  'droplets',
  'runEarned',
  'lifetimeEarned',
  'upgrades',
  'moonseeds',
  'lastSimulatedAt',
];
const UPGRADE_KEYS = ['gutters', 'cisterns', 'moonwells'];
const ISO_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export type ChillAuthorizationParameters = {
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes: ChillOAuthScope[];
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function oneParam(params: URLSearchParams, name: string): string | null {
  const values = params.getAll(name);
  return values.length === 1 ? values[0]! : null;
}

export function parseChillAuthorizationParameters(
  params: URLSearchParams,
  allowedRedirectUri: string,
): ChillAuthorizationParameters | null {
  if ([...params.keys()].some((name) => !AUTHORIZATION_PARAMETER_NAMES.has(name))) return null;

  const responseType = oneParam(params, 'response_type');
  const clientId = oneParam(params, 'client_id');
  const redirectUri = oneParam(params, 'redirect_uri');
  const rawScopes = oneParam(params, 'scope');
  const state = oneParam(params, 'state');
  const codeChallenge = oneParam(params, 'code_challenge');
  const codeChallengeMethod = oneParam(params, 'code_challenge_method');
  if (
    responseType !== 'code' ||
    clientId !== CHILL_OAUTH_CLIENT_ID ||
    !allowedRedirectUri ||
    redirectUri !== allowedRedirectUri ||
    !rawScopes ||
    !state ||
    !codeChallenge ||
    codeChallengeMethod !== 'S256'
  ) {
    return null;
  }

  const scopes = rawScopes.split(' ').filter(Boolean);
  if (
    scopes.length === 0 ||
    new Set(scopes).size !== scopes.length ||
    scopes.some((scope) => !CHILL_SCOPE_SET.has(scope)) ||
    state.length < 32 ||
    state.length > 512 ||
    !/^[A-Za-z0-9._~-]+$/.test(state) ||
    !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)
  ) {
    return null;
  }

  return {
    redirectUri,
    state,
    codeChallenge,
    scopes: scopes as ChillOAuthScope[],
  };
}

export function generateChillOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashChillOpaqueToken(token: string): string {
  return hashToken(token);
}

export function verifyChillPkce(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  return Buffer.from(hashToken(verifier), 'hex').toString('base64url') === challenge;
}

function isNonnegativeFiniteAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}

function isNonnegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && typeof value === 'number' && value >= 0;
}

function isIsoDateTime(value: string): boolean {
  if (!ISO_DATE_TIME_PATTERN.test(value) || !Number.isFinite(Date.parse(value))) return false;
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value.slice(0, 10);
}

export function validateChillSave(value: unknown): ChillSave | null {
  if (!isPlainRecord(value) || !hasExactKeys(value, SAVE_KEYS)) return null;
  const droplets = value.droplets;
  const runEarned = value.runEarned;
  const lifetimeEarned = value.lifetimeEarned;
  const moonseeds = value.moonseeds;
  const lastSimulatedAt = value.lastSimulatedAt;
  const upgrades = value.upgrades;
  const gutters = isPlainRecord(upgrades) ? upgrades.gutters : undefined;
  const cisterns = isPlainRecord(upgrades) ? upgrades.cisterns : undefined;
  const moonwells = isPlainRecord(upgrades) ? upgrades.moonwells : undefined;
  if (value.schemaVersion !== 1) return null;
  if (
    !isNonnegativeFiniteAmount(droplets) ||
    !isNonnegativeFiniteAmount(runEarned) ||
    !isNonnegativeFiniteAmount(lifetimeEarned) ||
    runEarned > lifetimeEarned ||
    !isNonnegativeSafeInteger(moonseeds) ||
    typeof lastSimulatedAt !== 'string' ||
    !isIsoDateTime(lastSimulatedAt) ||
    !isPlainRecord(upgrades) ||
    !hasExactKeys(upgrades, UPGRADE_KEYS) ||
    !isNonnegativeSafeInteger(gutters) ||
    !isNonnegativeSafeInteger(cisterns) ||
    !isNonnegativeSafeInteger(moonwells)
  ) {
    return null;
  }

  return {
    schemaVersion: 1,
    droplets,
    runEarned,
    lifetimeEarned,
    upgrades: {
      gutters,
      cisterns,
      moonwells,
    },
    moonseeds,
    lastSimulatedAt,
  };
}
