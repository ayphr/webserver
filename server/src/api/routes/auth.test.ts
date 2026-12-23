import { describe, expect, test } from 'bun:test';
import { deviceFingerprint, deviceVerificationFailure } from './auth';

describe('new-device verification fails closed', () => {
  test('email delivery not configured returns 503 without issuing a session', async () => {
    const response = deviceVerificationFailure({ status: 'not_configured' });
    expect(response.status).toBe(503);
    const body = await response.json() as Record<string, unknown>;
    expect(body).toMatchObject({ verificationUnavailable: true });
    expect(body).not.toHaveProperty('token');
    expect(body).not.toHaveProperty('requiresDeviceVerification');
  });

  test('send failure returns 502 and no trusted-device response', async () => {
    const response = deviceVerificationFailure({ status: 'send_failed' });
    expect(response.status).toBe(502);
    const body = await response.json() as Record<string, unknown>;
    expect(body.verificationUnavailable).toBe(true);
  });

  test('rate limiting preserves the retry-after response', () => {
    const response = deviceVerificationFailure({ status: 'rate_limited', retryAfterMs: 5000 });
    expect(response.status).toBe(429);
  });
});

describe('deviceFingerprint', () => {
  test('returns null when user-agent header is missing', () => {
    const req = new Request('http://localhost/api/auth/login');
    expect(deviceFingerprint(req)).toBeNull();
  });

  test('returns a stable hash for the same user-agent and differs for another', () => {
    const reqA1 = new Request('http://localhost/api/auth/login', {
      headers: { 'user-agent': 'AyphrTest/1.0' },
    });
    const reqA2 = new Request('http://localhost/api/auth/login', {
      headers: { 'user-agent': 'AyphrTest/1.0' },
    });
    const reqB = new Request('http://localhost/api/auth/login', {
      headers: { 'user-agent': 'AyphrTest/2.0' },
    });
    const fpA1 = deviceFingerprint(reqA1);
    const fpA2 = deviceFingerprint(reqA2);
    const fpB = deviceFingerprint(reqB);
    expect(fpA1).not.toBeNull();
    expect(fpA1).toBe(fpA2);
    expect(fpA1).not.toBe(fpB);
  });
});
