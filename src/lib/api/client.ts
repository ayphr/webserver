import { type ApiErrorBody } from '@common';
import { getActiveUserUuid, removeStoredAccount } from '../accounts';
import { isAbortError, reportServerError } from '../serverErrors';

export type ApiClientConfig = {
  baseUrl?: string;
  /** Invoked when an authenticated request is rejected with a 401. */
  onUnauthorized?: () => void;
  /** Invoked when auth is fully cleared. */
  onAuthCleared?: () => void | Promise<void>;
};

export type RequestOptions = Omit<RequestInit, 'body'> & {
  body?: unknown;
  auth?: boolean;
  /** Return the response body verbatim instead of parsing JSON. */
  raw?: boolean;
  /** Return the response body as a Blob (e.g. PDF preview downloads). */
  blob?: boolean;
  /** Skip automatically surfacing 5xx and network failures in the global error banner. */
  suppressErrorBanner?: boolean;
};

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  readonly url: string;

  constructor(message: string, status: number, body: unknown, url: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.url = url;
  }

  /** Server-provided retry delay for 429 responses. */
  get retryAfterSeconds(): number | undefined {
    if (this.status !== 429) return undefined;
    const body = this.body as (ApiErrorBody & { retryAfterSeconds?: number }) | null;
    const seconds = body?.retryAfterSeconds;
    return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0
      ? seconds
      : undefined;
  }
}

function normalizeBaseUrl(baseUrl?: string) {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

function buildUrl(baseUrl: string, path: string) {
  if (!baseUrl) return path;
  return `${baseUrl}${path}`;
}

function isIsoDateString(value: string) {
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === value;
}

function reviveDateValues<T>(value: T): T {
  if (value instanceof Date) {
    return value;
  }

  if (typeof value === 'string') {
    return (isIsoDateString(value) ? new Date(value) : value) as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => reviveDateValues(item)) as T;
  }

  if (!value || typeof value !== 'object') {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, nestedValue]) => [key, reviveDateValues(nestedValue)])
  ) as T;
}

async function readResponseBody(response: Response) {
  const text = await response.text();
  if (!text) return null;

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      return reviveDateValues(JSON.parse(text) as unknown);
    } catch {
      return text;
    }
  }

  return text;
}

export function createRequestClient(config: ApiClientConfig = {}) {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const onUnauthorized = config.onUnauthorized;
  const onAuthCleared = config.onAuthCleared;

  async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const headers = new Headers(options.headers);

    let body: BodyInit | undefined;
    if (options.body !== undefined) {
      if (options.body instanceof FormData) {
        body = options.body;
      } else {
        headers.set('content-type', 'application/json');
        body = JSON.stringify(options.body);
      }
    }

    const { suppressErrorBanner = false, ...fetchOptions } = options;
    let response: Response;
    try {
      response = await fetch(buildUrl(baseUrl, path), {
        ...fetchOptions,
        credentials: options.auth === false ? 'include' : 'include',
        headers,
        body,
      });
    } catch (error) {
      if (!suppressErrorBanner && !isAbortError(error)) {
        reportServerError({
          title: 'Connection error',
          message: 'Could not reach the server. Check your connection and try again.',
        });
      }
      throw error;
    }

    // Raw exports are already the exact text we want to hand to the browser.
    // Errors still go through the regular parser so messages and 429/401 handling stay intact.
    const responseBody = response.ok && options.blob
      ? await response.blob()
      : response.ok && options.raw
        ? await response.text()
        : await readResponseBody(response);

    if (!response.ok) {
      const errorMessage = typeof responseBody === 'string'
        ? responseBody
        : (responseBody as ApiErrorBody | null)?.error
        ?? (responseBody as ApiErrorBody | null)?.message
        ?? `Request failed with status ${response.status}`;

      if (response.status === 401 && options.auth !== false) {
        const currentUserUuid = getActiveUserUuid();
        if (currentUserUuid) removeStoredAccount(currentUserUuid);
        await onAuthCleared?.();
        onUnauthorized?.();
      } else if (response.status >= 500 && !suppressErrorBanner) {
        reportServerError({
          title: 'Server error',
          message: errorMessage,
        });
      }

      throw new ApiError(errorMessage, response.status, responseBody, response.url);
    }

    return responseBody as T;
  }

  async function requestJson<T>(path: string, options: RequestOptions = {}) {
    return request<T>(path, options);
  }

  async function requestText(path: string, options: RequestOptions = {}) {
    const body = await request<unknown>(path, options);
    return typeof body === 'string' ? body : '';
  }

  async function requestRawText(path: string, options: RequestOptions = {}) {
    return request<string>(path, { ...options, raw: true });
  }

  async function requestBlob(path: string, options: RequestOptions = {}) {
    return request<Blob>(path, { ...options, blob: true });
  }

  return {
    baseUrl,
    requestJson,
    requestText,
    requestRawText,
    requestBlob,
  };
}

export type RequestClient = ReturnType<typeof createRequestClient>;
