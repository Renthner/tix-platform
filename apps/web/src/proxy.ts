import createIntlMiddleware from 'next-intl/middleware';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { DEFAULT_LOCALE_HEADER, isAdminPath, localizedPath } from '@tix/shared';
import { routing } from './i18n/routing';
import { AREA_HEADER } from './lib/theme';
import { buildCsp, newNonce, reportingEndpoints } from './server/csp';
import { getDefaultLocale } from './server/default-locale';
import { maintenanceGate } from './server/maintenance-gate';
import { logger } from './server/logger';
import {
  PAGE_CACHE_FILL_HEADER,
  PAGE_CACHE_FILL_ID_HEADER,
  withPageCacheFallback,
} from './server/page-cache';
import {
  isPageCacheFill,
  markPageCache,
  pageCacheDecision,
  type PageCacheDecision,
} from './server/page-cache-proxy';
import { getSeoIndexing } from './server/seo-indexing';
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  newSessionToken,
  sessionIdFromToken,
} from './server/session-token';
import { LOCALE_COOKIE_NAME, secureCookies } from './lib/secure-cookies';

/**
 * The unprefixed language is the live shop default (Settings → General), so the middleware is
 * configured per request; creating one is only a config object, memoised per default locale.
 */
const intlByDefault = new Map<string, ReturnType<typeof createIntlMiddleware>>();
function intlFor(defaultLocale: (typeof routing.locales)[number]) {
  let middleware = intlByDefault.get(defaultLocale);
  if (!middleware) {
    middleware = createIntlMiddleware({ ...routing, defaultLocale });
    intlByDefault.set(defaultLocale, middleware);
  }
  return middleware;
}
/** Admin pages reachable without a session (sign-in, forgot password, invitation / reset links). */
const ADMIN_LOGIN = new RegExp(
  `^/(?:(?:${routing.locales.join('|')})/)?admin/(?:login|forgot-password|reset-password|accept-invite|verify-email)/?$`,
);

/**
 * Runs before every page request:
 *  1. locale negotiation / prefixing (next-intl),
 *  2. issues the anonymous session cookie (cart + waiting-room identity),
 *  3. optimistic admin guard (real authorisation happens in layouts and actions),
 *  4. HTML page cache for anonymous visitors of the start and event pages (`server/page-cache*`).
 * While a backup restore runs, every page (and server action) answers 503 first.
 */
export default async function proxy(request: NextRequest): Promise<NextResponse | Response> {
  const blocked = await maintenanceGate(request);
  if (blocked) return blocked;
  const { pathname } = request.nextUrl;
  const defaultLocale = await getDefaultLocale();
  if (isAdminPath(pathname) && !ADMIN_LOGIN.test(pathname) && !request.cookies.has('tix_admin')) {
    const prefix = pathname.split('/')[1] ?? '';
    const locale = (routing.locales as readonly string[]).includes(prefix) ? prefix : defaultLocale;
    return NextResponse.redirect(
      new URL(localizedPath(locale, '/admin/login', defaultLocale), request.url),
    );
  }

  // CSP nonce: next-intl copies the request headers when it builds the (rewritten) request, so
  // the headers must be set before it runs. Next reads the nonce from the CSP request header.
  const nonce = newNonce();
  const forwardedProto = request.headers.get('x-forwarded-proto');
  const csp = buildCsp(nonce, process.env, forwardedProto);
  request.headers.set('x-nonce', nonce);
  // Same value the URL rules used; set (not append) so a client-sent header is overwritten.
  request.headers.set(DEFAULT_LOCALE_HEADER, defaultLocale);
  // Shop or admin portal (the colour theme and brand colour only apply to the shop).
  request.headers.set(AREA_HEADER, isAdminPath(pathname) ? 'admin' : 'shop');
  request.headers.set('Content-Security-Policy', csp);
  // Page cache: only the internal render of this process may carry the fill headers (the page
  // reports its sale-state hint under the fill id); never let a client set them.
  const internalFill = isPageCacheFill(request.headers);
  request.headers.delete(PAGE_CACHE_FILL_HEADER);
  if (!internalFill) request.headers.delete(PAGE_CACHE_FILL_ID_HEADER);
  const intl = intlFor(defaultLocale)(request);
  // Cookies are Secure when the app is served over https (APP_URL or the proxy's
  // X-Forwarded-Proto); next-intl sets its locale cookie without that flag.
  const secure = secureCookies(process.env.APP_URL, forwardedProto);
  const localeCookie = intl.cookies.get(LOCALE_COOKIE_NAME);
  if (secure && localeCookie) intl.cookies.set({ ...localeCookie, secure: true });
  // Any failure of the page cache (decision, fill, building the hit) falls back to the normal
  // render of this request without a cache marker.
  const cached: PageCacheDecision = internalFill
    ? { kind: 'none' }
    : await withPageCacheFallback<PageCacheDecision>(
        () =>
          pageCacheDecision({
            request,
            intl,
            nonce,
            defaultLocale,
            locales: routing.locales,
          }),
        { kind: 'none' },
        (err) => logger.error({ err, path: pathname }, 'page cache failed, rendering normally'),
      );
  const response = cached.kind === 'served' ? cached.response : intl;
  if (cached.kind !== 'none') {
    markPageCache(response, cached.kind === 'served' ? cached.outcome : cached.kind);
  }
  response.headers.set('Content-Security-Policy', csp);
  // CSP violation reports: Reporting API over https, `report-uri` in the policy otherwise (see
  // docs/reference/ARCHITECTURE.md, "Security headers").
  const endpoints = reportingEndpoints(process.env, forwardedProto);
  if (endpoints) response.headers.set('Reporting-Endpoints', endpoints);
  // Settings → SEO: indexing switched off (e.g. a test or demo server).
  if (!(await getSeoIndexing())) response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  const secret = process.env.SESSION_SECRET;
  if (secret && !sessionIdFromToken(request.cookies.get(SESSION_COOKIE)?.value, secret)) {
    const { token } = newSessionToken(secret);
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    });
  }
  return response;
}

export const config = {
  // Everything except API routes, Next internals, the socket endpoint and static files.
  matcher: ['/((?!api|_next|_vercel|socket\\.io|.*\\..*).*)'],
};
