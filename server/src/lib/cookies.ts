import { CLIENT_URL, NODE_ENV } from '../env';

export const SESSION_COOKIE_NAME = 'ayphr_session';
export const JAR_COOKIE_NAME = 'ayphr_jar';
export const TRUSTED_DEVICE_COOKIE_NAME = 'ayphr_device';

const SESSION_COOKIE_MAX_AGE_SECONDS = 48 * 60 * 60;
const JAR_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const TRUSTED_DEVICE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

function resolveCookieDomain(clientUrl: string): string | null {
  try {
    const parsed = new URL(clientUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;
    const parts = host.split('.');
    if (parts.length < 2) return null;
    return `.${parts.slice(-2).join('.')}`;
  } catch {
    return null;
  }
}

const COOKIE_DOMAIN = resolveCookieDomain(CLIENT_URL);
const COOKIE_SECURE = NODE_ENV === 'production' || CLIENT_URL.startsWith('https://');

export function parseCookies(cookieHeader: string | null): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!cookieHeader) return cookies;

  for (const part of cookieHeader.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const rawValue = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies.set(name, decodeURIComponent(rawValue));
    } catch {
      cookies.set(name, rawValue);
    }
  }

  return cookies;
}

export function getCookie(request: Request, name: string): string | null {
  return parseCookies(request.headers.get('cookie')).get(name) ?? null;
}

function serializeCookie(
  name: string,
  value: string,
  options: { path: string; maxAge: number },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${options.maxAge}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (COOKIE_SECURE) parts.push('Secure');
  if (COOKIE_DOMAIN) parts.push(`Domain=${COOKIE_DOMAIN}`);
  return parts.join('; ');
}

export function buildSessionCookie(token: string | null): string {
  if (!token) {
    return serializeCookie(SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
  }
  return serializeCookie(SESSION_COOKIE_NAME, token, {
    path: '/',
    maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
  });
}

export function buildJarCookie(jarId: string | null): string {
  if (!jarId) {
    return serializeCookie(JAR_COOKIE_NAME, '', { path: '/api', maxAge: 0 });
  }
  return serializeCookie(JAR_COOKIE_NAME, jarId, {
    path: '/api',
    maxAge: JAR_COOKIE_MAX_AGE_SECONDS,
  });
}

export function buildTrustedDeviceCookie(token: string): string {
  return serializeCookie(TRUSTED_DEVICE_COOKIE_NAME, token, {
    path: '/',
    maxAge: TRUSTED_DEVICE_COOKIE_MAX_AGE_SECONDS,
  });
}

export function withSetCookies(response: Response, cookies: readonly string[]): Response {
  if (cookies.length === 0) return response;
  const headers = new Headers(response.headers);
  for (const cookie of cookies) {
    headers.append('Set-Cookie', cookie);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
