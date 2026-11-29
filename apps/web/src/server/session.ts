import 'server-only';
import { cookies, headers } from 'next/headers';
import { getEnv } from './env';
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  newSessionToken,
  sessionIdFromToken,
} from './session-token';
import {
  CLEAR_SITE_DATA_COOKIE,
  CLEAR_SITE_DATA_COOKIE_MAX_AGE_SECONDS,
} from '../lib/clear-site-data';
import { secureCookies } from '../lib/secure-cookies';

/** Secure when this request is served over https (APP_URL or the proxy's X-Forwarded-Proto). */
export async function requestUsesHttps(): Promise<boolean> {
  return secureCookies(getEnv().APP_URL, (await headers()).get('x-forwarded-proto'));
}

export async function cookieDefaults(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: await requestUsesHttps(),
    path: '/',
    maxAge,
  };
}

/**
 * After a sign-out: flags the browser so the next page asks for `Clear-Site-Data`
 * (`lib/clear-site-data.ts`). Readable by client code on purpose (it carries no secret).
 */
export async function flagClearSiteData(): Promise<void> {
  (await cookies()).set(CLEAR_SITE_DATA_COOKIE, '1', {
    httpOnly: false,
    sameSite: 'lax',
    secure: await requestUsesHttps(),
    path: '/',
    maxAge: CLEAR_SITE_DATA_COOKIE_MAX_AGE_SECONDS,
  });
}

/** Session id from the signed cookie (set by the proxy on the first page view). */
export async function readSessionId(): Promise<string | null> {
  const jar = await cookies();
  return sessionIdFromToken(jar.get(SESSION_COOKIE)?.value, getEnv().SESSION_SECRET);
}

/** Route handlers / server actions only: creates the session cookie when missing. */
export async function ensureSessionId(): Promise<string> {
  const existing = await readSessionId();
  if (existing) return existing;
  const { sid, token } = newSessionToken(getEnv().SESSION_SECRET);
  (await cookies()).set(SESSION_COOKIE, token, await cookieDefaults(SESSION_TTL_SECONDS));
  return sid;
}

export const passCookieName = (eventId: string) => `tix_qp_${eventId.replaceAll('-', '')}`;

export async function readPassToken(eventId: string): Promise<string | undefined> {
  return (await cookies()).get(passCookieName(eventId))?.value;
}

export async function writePassToken(
  eventId: string,
  token: string,
  expiresAt: number,
): Promise<void> {
  const maxAge = Math.max(1, Math.floor((expiresAt - Date.now()) / 1000));
  (await cookies()).set(passCookieName(eventId), token, await cookieDefaults(maxAge));
}
