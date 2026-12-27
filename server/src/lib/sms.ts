import { createHash, randomInt } from 'node:crypto';
import { MOBILE_MESSAGE_PASS, MOBILE_MESSAGE_SENDER, MOBILE_MESSAGE_USER } from '../env';
import { createLogger } from './logger';

const log = createLogger('sms');

const MOBILE_MESSAGE_API_URL = 'https://api.mobilemessage.com.au/v1/messages';
const SMS_TIMEOUT_MS = 10_000;
const MAX_CONCURRENT_REQUESTS = 5;

let activeRequests = 0;

/**
 * Normalizes an Australian mobile number into international digit-only format
 * (`614xxxxxxxx`) accepted by Mobile Message. Rejects landlines, short codes,
 * and non-Australian numbers.
 */
export function normalizeAustralianMobile(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^04\d{8}$/.test(cleaned)) {
    return `61${cleaned.slice(1)}`;
  }
  if (/^\+?614\d{8}$/.test(cleaned)) {
    return cleaned.replace(/^\+/, '');
  }
  return null;
}

/**
 * Counts GSM-7 SMS parts for a message. Single-part GSM-7 holds up to 160 chars;
 * concatenated GSM-7 holds 153 chars per part.
 */
export function countSmsParts(message: string): number {
  const length = message.length;
  if (length <= 0) return 0;
  if (length <= 160) return 1;
  return Math.ceil(length / 153);
}

/** Replaces common non-GSM characters so alerts stay within GSM-7 encoding. */
export function toGsm7Text(message: string): string {
  return message
    .replace(/\u00b0/g, ' ') // degree sign -> space (e.g. "24.5 C")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u00b7/g, '|')
    .replace(/\s+/g, ' ')
    .trim();
}

export function generateSmsCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashSmsCode(code: string, integrationId: string, teamId: string): string {
  return createHash('sha256').update(`${teamId}:${integrationId}:${code.trim()}`).digest('hex');
}

export type SmsConfig = {
  user: string;
  pass: string;
  sender: string;
};

export function getSmsConfig(): SmsConfig | null {
  if (!MOBILE_MESSAGE_USER || !MOBILE_MESSAGE_PASS || !MOBILE_MESSAGE_SENDER) {
    return null;
  }
  return {
    user: MOBILE_MESSAGE_USER,
    pass: MOBILE_MESSAGE_PASS,
    sender: MOBILE_MESSAGE_SENDER,
  };
}

export function isSmsConfigured(): boolean {
  return getSmsConfig() !== null;
}

export type SendSmsInput = {
  to: string;
  message: string;
  customRef?: string;
  idempotencyKey?: string;
};

export type SendSmsResult =
  | { ok: true; messageId?: string; cost: number; status: number }
  | { ok: false; error: string; status?: number; retryable?: boolean };

export type SendSmsDependencies = {
  config?: SmsConfig | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

type MobileMessageApiResponse = {
  status?: string;
  total_cost?: number;
  error?: string;
  results?: Array<{
    status?: string;
    cost?: number;
    message_id?: string;
    error?: string;
  }>;
};

function mapHttpError(status: number, apiError?: string): { error: string; retryable: boolean } {
  if (status === 401) return { error: 'SMS provider authentication failed', retryable: false };
  if (status === 403) return { error: apiError || 'Insufficient SMS provider credits', retryable: false };
  if (status === 429) return { error: 'SMS provider busy, please retry', retryable: true };
  if (status >= 500) return { error: apiError || 'SMS provider unavailable', retryable: true };
  return { error: apiError || `SMS request rejected (${status})`, retryable: false };
}

export async function sendSms(
  input: SendSmsInput,
  deps: SendSmsDependencies = {},
): Promise<SendSmsResult> {
  const config = deps.config !== undefined ? deps.config : getSmsConfig();
  if (!config) {
    return { ok: false, error: 'SMS alerting is not configured on the server' };
  }

  const normalizedTo = normalizeAustralianMobile(input.to);
  if (!normalizedTo) {
    return { ok: false, error: 'Invalid Australian mobile number' };
  }

  const message = toGsm7Text(input.message);
  if (!message) {
    return { ok: false, error: 'SMS message cannot be empty' };
  }

  if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
    return { ok: false, error: 'SMS concurrency limit reached, please retry', status: 429, retryable: true };
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SMS_TIMEOUT_MS;
  const auth = Buffer.from(`${config.user}:${config.pass}`).toString('base64');
  const idempotencyKey = input.idempotencyKey ?? crypto.randomUUID();

  activeRequests += 1;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(MOBILE_MESSAGE_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          messages: [
            {
              to: normalizedTo,
              message,
              sender: config.sender,
              ...(input.customRef ? { custom_ref: input.customRef.slice(0, 255) } : {}),
            },
          ],
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    let data: MobileMessageApiResponse = {};
    try {
      data = (await response.json()) as MobileMessageApiResponse;
    } catch {
      // Non-JSON response handled below by HTTP status.
    }

    if (!response.ok) {
      const mapped = mapHttpError(response.status, data.error);
      log.warn({ status: response.status, error: data.error, customRef: input.customRef }, 'Mobile Message send failed');
      return { ok: false, error: mapped.error, status: response.status, retryable: mapped.retryable };
    }

    const first = data.results?.[0];
    if (first && first.status && first.status !== 'success') {
      log.warn({ resultStatus: first.status, error: first.error, customRef: input.customRef }, 'Mobile Message rejected recipient');
      return { ok: false, error: first.error || `SMS rejected (${first.status})`, status: response.status };
    }

    return {
      ok: true,
      messageId: first?.message_id,
      cost: typeof first?.cost === 'number' ? first.cost : countSmsParts(message),
      status: response.status,
    };
  } catch (error) {
    const messageText = error instanceof Error ? error.message : 'SMS delivery failed';
    log.warn({ error, customRef: input.customRef }, 'Mobile Message request threw');
    return { ok: false, error: messageText, retryable: true };
  } finally {
    activeRequests = Math.max(0, activeRequests - 1);
  }
}
