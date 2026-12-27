import { describe, expect, test } from 'bun:test';
import {
  countSmsParts,
  generateSmsCode,
  hashSmsCode,
  normalizeAustralianMobile,
  sendSms,
  toGsm7Text,
} from './sms';

describe('sms helpers', () => {
  test('normalizes valid Australian mobile numbers', () => {
    expect(normalizeAustralianMobile('0412345678')).toBe('61412345678');
    expect(normalizeAustralianMobile('0412 345 678')).toBe('61412345678');
    expect(normalizeAustralianMobile('+61 412-345-678')).toBe('61412345678');
    expect(normalizeAustralianMobile('61412345678')).toBe('61412345678');
  });

  test('rejects landlines and non-Australian numbers', () => {
    expect(normalizeAustralianMobile('0298765432')).toBeNull();
    expect(normalizeAustralianMobile('+14155551234')).toBeNull();
    expect(normalizeAustralianMobile('041234567')).toBeNull();
    expect(normalizeAustralianMobile('')).toBeNull();
  });

  test('counts GSM-7 SMS parts accurately', () => {
    expect(countSmsParts('')).toBe(0);
    expect(countSmsParts('a'.repeat(160))).toBe(1);
    expect(countSmsParts('a'.repeat(161))).toBe(2);
    expect(countSmsParts('a'.repeat(306))).toBe(2);
    expect(countSmsParts('a'.repeat(307))).toBe(3);
  });

  test('normalizes common non-GSM punctuation to GSM-7', () => {
    expect(toGsm7Text('Temp: 24.5°C · High — ok')).toBe('Temp: 24.5 C | High - ok');
  });

  test('generates 6-digit codes and deterministic scoped SHA-256 hashes', () => {
    const code = generateSmsCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(hashSmsCode(code, 'int-1', 'team-1')).toBe(hashSmsCode(` ${code} `, 'int-1', 'team-1'));
    expect(hashSmsCode(code, 'int-1', 'team-1')).not.toBe(hashSmsCode(code, 'int-2', 'team-1'));
    expect(hashSmsCode(code, 'int-1', 'team-1')).not.toBe(hashSmsCode(code, 'int-1', 'team-2'));
  });

  test('sendSms sends Basic auth, Idempotency-Key, and normalized recipient', async () => {
    let seenUrl = '';
    let seenHeaders: Record<string, string> = {};
    let seenBody: Record<string, unknown> = {};

    const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      seenUrl = String(url);
      seenHeaders = Object.fromEntries(new Headers(init?.headers).entries());
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          status: 'complete',
          total_cost: 1,
          results: [{ status: 'success', cost: 1, message_id: 'msg-123' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const result = await sendSms(
      { to: '0412 345 678', message: 'Test alert', customRef: 'alert-1', idempotencyKey: 'idem-1' },
      { config: { user: 'u', pass: 'p', sender: 'Ayphr' }, fetchImpl: mockFetch },
    );

    expect(result).toEqual({ ok: true, messageId: 'msg-123', cost: 1, status: 200 });
    expect(seenUrl).toBe('https://api.mobilemessage.com.au/v1/messages');
    expect(seenHeaders.authorization).toBe(`Basic ${Buffer.from('u:p').toString('base64')}`);
    expect(seenHeaders['idempotency-key']).toBe('idem-1');
    expect(seenBody).toEqual({
      messages: [
        {
          to: '61412345678',
          message: 'Test alert',
          sender: 'Ayphr',
          custom_ref: 'alert-1',
        },
      ],
    });
  });

  test('sendSms surfaces HTTP errors without throwing', async () => {
    const mockFetch = (async () =>
      new Response(JSON.stringify({ error: 'Insufficient credits' }), { status: 403 })) as unknown as typeof fetch;

    const result = await sendSms(
      { to: '0412345678', message: 'Hello' },
      { config: { user: 'u', pass: 'p', sender: 'Ayphr' }, fetchImpl: mockFetch },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.error).toBe('Insufficient credits');
    }
  });
});
