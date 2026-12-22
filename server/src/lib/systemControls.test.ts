import { afterEach, describe, expect, test } from 'bun:test';
import { DEFAULT_SYSTEM_CONTROLS } from '@common';
import {
  featureDisabledResponse,
  isAutomationsEnabled,
  isGlobalServiceSuspended,
  isGlobalSignUpsEnabled,
  isIrisEnabled,
  isQueriesEnabled,
  resetSystemControlsCacheForTests,
  serviceSuspendedResponse,
  setSystemControlsCacheForTests,
} from './systemControls';

afterEach(() => {
  resetSystemControlsCacheForTests();
});

describe('systemControls helpers', () => {
  test('reflect cached control flags accurately', async () => {
    setSystemControlsCacheForTests({
      ...DEFAULT_SYSTEM_CONTROLS,
      globalSignUpsEnabled: false,
      irisEnabled: false,
      queriesEnabled: true,
      automationsEnabled: false,
      globalServiceSuspension: true,
    });

    expect(await isGlobalSignUpsEnabled()).toBe(false);
    expect(await isIrisEnabled()).toBe(false);
    expect(await isQueriesEnabled()).toBe(true);
    expect(await isAutomationsEnabled()).toBe(false);
    expect(await isGlobalServiceSuspended()).toBe(true);
  });

  test('serviceSuspendedResponse returns 503 with flag', async () => {
    const res = serviceSuspendedResponse();
    expect(res.status).toBe(503);
    const body = (await res.json()) as { serviceSuspended?: boolean; error?: string };
    expect(body.serviceSuspended).toBe(true);
    expect(typeof body.error).toBe('string');
  });

  test('featureDisabledResponse returns 503 with controlDisabled key', async () => {
    const res = featureDisabledResponse('automations');
    expect(res.status).toBe(503);
    const body = (await res.json()) as { controlDisabled?: string; error?: string };
    expect(body.controlDisabled).toBe('automations');
    expect(body.error).toContain('Automations');
  });
});
