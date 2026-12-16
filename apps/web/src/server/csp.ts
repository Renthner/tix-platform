/**
 * Content-Security-Policy for HTML responses (built per request in `proxy.ts`).
 *
 * Nonce + 'strict-dynamic': Next.js reads the nonce from the request's CSP header and stamps
 * its own scripts with it. `style-src 'unsafe-inline'` stays because Konva, TipTap and React
 * inline `style` attributes need it. `upgrade-insecure-requests` is only sent when the app
 * itself is served over https, so plain-http installs keep working.
 */
/** Same-origin endpoint that receives CSP violation reports (`app/api/csp-report/route.ts`). */
export const CSP_REPORT_PATH = '/api/csp-report';
/** Endpoint name in `Reporting-Endpoints`, referenced by `report-to`. */
export const CSP_REPORT_GROUP = 'csp';

type Env = Record<string, string | undefined>;

/**
 * Served over https: APP_URL is https or the request's `X-Forwarded-Proto` (set by the built-in
 * proxy, https only from TRUSTED_PROXIES) says so – the same rule as `lib/secure-cookies.ts`
 * (inlined: this module has no imports so the unit tests can load it directly). The page cache
 * keys on the forwarded proto, and the policy of a cache hit is built per request here.
 */
function servedOverHttps(env: Env, forwardedProto?: string | null): boolean {
  if ((env.APP_URL ?? '').startsWith('https://')) return true;
  return forwardedProto?.split(',')[0]?.trim().toLowerCase() === 'https';
}

/**
 * Reporting directives: `report-uri` always (the legacy path, the only one plain-http installs
 * get – Chrome honours `Reporting-Endpoints` only in secure contexts and ignores `report-uri` once
 * `report-to` is present), plus `report-to` with the Reporting API endpoint when served over https.
 */
function reportingDirectives(env: Env, forwardedProto?: string | null): string[] {
  const out = [`report-uri ${CSP_REPORT_PATH}`];
  if (servedOverHttps(env, forwardedProto)) out.push(`report-to ${CSP_REPORT_GROUP}`);
  return out;
}

/** `Reporting-Endpoints` header value, or null when the Reporting API is not used (plain http). */
export function reportingEndpoints(env: Env, forwardedProto?: string | null): string | null {
  return servedOverHttps(env, forwardedProto) ? `${CSP_REPORT_GROUP}="${CSP_REPORT_PATH}"` : null;
}

export function newNonce(): string {
  return btoa(crypto.randomUUID());
}

export function buildCsp(nonce: string, env: Env, forwardedProto?: string | null): string {
  const dev = env.NODE_ENV === 'development';
  const connect = ["'self'"];
  // The realtime gateway may live on another origin (REALTIME_PUBLIC_URL); sockets use ws(s).
  if (env.REALTIME_PUBLIC_URL) {
    try {
      const u = new URL(env.REALTIME_PUBLIC_URL);
      connect.push(u.origin, `${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}`);
    } catch {
      // invalid URL: env validation reports it elsewhere
    }
  }
  if (dev) connect.push('ws:', 'http://localhost:*');
  const https = servedOverHttps(env, forwardedProto);
  const directives = [
    `default-src 'self'`,
    // 'report-sample': violation reports carry the first 40 characters of a blocked inline script.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'report-sample'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    // https: lets the e-mail template preview show remotely hosted images; images cannot run code.
    `img-src 'self' data: blob: https:`,
    `font-src 'self' data:`,
    `connect-src ${connect.join(' ')}`,
    `frame-src 'self' blob:`,
    // Same rule as img-src: the custom start page may embed https video/audio (the custom-HTML
    // sanitiser allows https and relative media URLs only); media cannot run code.
    `media-src 'self' https:`,
    // Chrome renders the ticket designer's blob: PDF preview (iframe, designer.tsx) through its PDF
    // plugin, which object-src 'none' blocks; foreign plugins stay blocked.
    `object-src 'self' blob:`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ];
  if (https) directives.push('upgrade-insecure-requests');
  directives.push(...reportingDirectives(env, forwardedProto));
  return directives.join('; ');
}
