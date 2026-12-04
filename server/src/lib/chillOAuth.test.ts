import { createHash } from 'node:crypto';
import { describe, expect, test } from 'bun:test';
import {
  parseChillAuthorizationParameters,
  validateChillSave,
  verifyChillPkce,
} from './chillOAuth';
import type { ChillSave } from './db/internal';

const REDIRECT_URI = 'https://chill-game.netlify.app/oauth/callback';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

function authorizationParams(overrides: Record<string, string> = {}) {
  return new URLSearchParams({
    response_type: 'code',
    client_id: 'chill',
    redirect_uri: REDIRECT_URI,
    scope: 'chill.save.read chill.save.write',
    state: 'x'.repeat(43),
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    ...overrides,
  });
}

function validSave(): ChillSave {
  return {
    schemaVersion: 1,
    droplets: 25.75,
    runEarned: 20.25,
    lifetimeEarned: 100.5,
    upgrades: { gutters: 1, cisterns: 0, moonwells: 2 },
    moonseeds: 3,
    lastSimulatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('Chill OAuth validation', () => {
  test('accepts only a valid public client authorization request with PKCE S256', () => {
    const parsed = parseChillAuthorizationParameters(authorizationParams(), REDIRECT_URI);
    expect(parsed).toEqual({
      redirectUri: REDIRECT_URI,
      state: 'x'.repeat(43),
      codeChallenge: CHALLENGE,
      scopes: ['chill.save.read', 'chill.save.write'],
    });
    expect(verifyChillPkce(VERIFIER, CHALLENGE)).toBe(true);
  });

  test('rejects unsafe redirects, unsupported scopes, duplicate parameters, and non S256 requests', () => {
    expect(parseChillAuthorizationParameters(
      authorizationParams({ redirect_uri: 'https://attacker.example/callback' }),
      REDIRECT_URI,
    )).toBeNull();
    expect(parseChillAuthorizationParameters(
      authorizationParams({ scope: 'profile' }),
      REDIRECT_URI,
    )).toBeNull();
    expect(parseChillAuthorizationParameters(
      authorizationParams({ code_challenge_method: 'plain' }),
      REDIRECT_URI,
    )).toBeNull();
    expect(parseChillAuthorizationParameters(
      authorizationParams({ state: 'short' }),
      REDIRECT_URI,
    )).toBeNull();

    const duplicateClient = authorizationParams();
    duplicateClient.append('client_id', 'chill');
    expect(parseChillAuthorizationParameters(duplicateClient, REDIRECT_URI)).toBeNull();
  });

  test('verifies the supplied PKCE verifier and its allowed length', () => {
    expect(verifyChillPkce(`${VERIFIER}x`, CHALLENGE)).toBe(false);
    expect(verifyChillPkce('short', CHALLENGE)).toBe(false);
  });
});

describe('Chill save validation', () => {
  test('accepts fractional production and the full version 1 save shape', () => {
    expect(validateChillSave(validSave())).toEqual(validSave());
  });

  test('rejects unsupported versions, unknown fields, invalid counters, and invalid timestamps', () => {
    expect(validateChillSave({ ...validSave(), schemaVersion: 2 })).toBeNull();
    expect(validateChillSave({ ...validSave(), other: true })).toBeNull();
    expect(validateChillSave({ ...validSave(), droplets: Number.NaN })).toBeNull();
    expect(validateChillSave({ ...validSave(), lifetimeEarned: Number.MAX_SAFE_INTEGER + 1 })).toBeNull();
    expect(validateChillSave({ ...validSave(), runEarned: 101 })).toBeNull();
    expect(validateChillSave({ ...validSave(), moonseeds: -1 })).toBeNull();
    expect(validateChillSave({
      ...validSave(),
      upgrades: { gutters: 1.5, cisterns: 0, moonwells: 2 },
    })).toBeNull();
    expect(validateChillSave({ ...validSave(), lastSimulatedAt: 'yesterday' })).toBeNull();
    expect(validateChillSave({ ...validSave(), lastSimulatedAt: '2026-02-30T00:00:00.000Z' })).toBeNull();
  });
});
