/**
 * When cookies get the `Secure` flag. Standalone on purpose (no imports): used by `proxy.ts`,
 * `session.ts`, the i18n routing config and the `node --test` unit tests.
 *
 * Secure = the app is served over https: either APP_URL is an https URL, or the request arrived
 * over https according to `X-Forwarded-Proto`. The built-in proxy (docker/supervisor/proxy.mjs)
 * always overwrites that header – it passes `https` on only from a peer listed in TRUSTED_PROXIES
 * and sends `http` otherwise – so a forged value can only ever ADD the flag, never remove it.
 * Plain-http installs (and `next dev` on localhost) keep working without the flag.
 */
export function secureCookies(appUrl: string | undefined, forwardedProto?: string | null): boolean {
  if ((appUrl ?? '').startsWith('https://')) return true;
  const proto = forwardedProto?.split(',')[0]?.trim().toLowerCase();
  return proto === 'https';
}

/** Browser side: the same rule for cookies written by client code (`document.cookie`). */
export function secureCookieSuffix(): string {
  return typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
}

/** Name of next-intl's locale cookie (routing config). */
export const LOCALE_COOKIE_NAME = 'tix_locale';
