/**
 * CSP violation reports (`/api/csp-report`): parsing of both browser formats, data minimisation
 * and the dedupe / sampling in front of the logger. Standalone on purpose (no imports): used by
 * the route handler and the `node --test` unit tests.
 *
 * Formats:
 *  - Reporting API (`report-to`, `application/reports+json`): an array of
 *    `{ type: 'csp-violation', body: { documentURL, blockedURL, effectiveDirective, … } }`.
 *  - Legacy `report-uri` (`application/csp-report`): `{ 'csp-report': { 'document-uri', … } }`.
 *
 * Only what is needed to find the cause is kept: directive, blocked origin (or keyword), document
 * and source path without query string and with id-like segments masked, line/column and the
 * 40-character script sample. Never the policy (it carries the nonce), the referrer, the user
 * agent, the client address or a trusted-types sample (it is the start of assigned HTML and may
 * contain names).
 */

export const CSP_REPORT_MAX_BYTES = 16 * 1024;
/** Reports per request body that are looked at (a page load rarely produces more). */
const MAX_REPORTS_PER_BODY = 20;
const SAMPLE_MAX = 40;

export interface CspViolation {
  directive: string;
  /** Origin of the blocked URL, or a keyword such as `inline`, `eval`, `trusted-types-sink`. */
  blocked: string;
  /** Document origin + path (no query, ids masked). */
  document: string;
  source?: string;
  line?: number;
  column?: number;
  sample?: string;
  disposition: 'enforce' | 'report';
}

export function isCspReportContentType(contentType: string | null | undefined): boolean {
  const type = (contentType ?? '').split(';')[0]!.trim().toLowerCase();
  return (
    type === 'application/csp-report' ||
    type === 'application/reports+json' ||
    type === 'application/json'
  );
}

const EXTENSION_SCHEME = /^(chrome|moz|safari|safari-web|ms-browser|edge)-extension:/i;
const LOCALE_SEGMENT = /^[a-z]{2}$/;

/** Path segments that look like ids, numbers, tokens or order numbers are masked. */
function maskPath(pathname: string): string {
  return pathname
    .split('/')
    .map((seg) => ((/\d/.test(seg) && !LOCALE_SEGMENT.test(seg)) || seg.length > 40 ? ':id' : seg))
    .join('/')
    .slice(0, 200);
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : undefined;
}

/** `https://host/path?q#h` → `https://host/path` (masked); non-URLs → ''. */
function pageLocation(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return `${u.origin}${maskPath(u.pathname)}`;
  } catch {
    return '';
  }
}

function blockedOf(raw: string): string {
  const value = raw.trim();
  if (!value) return 'unknown';
  // Keywords the browsers send instead of a URL.
  if (/^[a-z-]+$/i.test(value)) return value.toLowerCase().slice(0, 40);
  try {
    const u = new URL(value);
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol.startsWith('ws')) {
      return u.origin;
    }
    return u.protocol.replace(/:$/, '').slice(0, 40);
  } catch {
    return 'unknown';
  }
}

function directiveOf(raw: string): string {
  const first = raw.trim().split(/\s+/)[0] ?? '';
  return /^[a-z-]{1,40}$/i.test(first) ? first.toLowerCase() : 'unknown';
}

function sampleOf(raw: string, directive: string, blocked: string): string | undefined {
  if (directive.includes('trusted-types') || blocked.startsWith('trusted-types')) return undefined;
  // eslint-disable-next-line no-control-regex
  const clean = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return clean ? clean.slice(0, SAMPLE_MAX) : undefined;
}

function normalise(fields: {
  document: string;
  blocked: string;
  effective: string;
  violated: string;
  source: string;
  line: unknown;
  column: unknown;
  sample: string;
  disposition: string;
}): CspViolation | null {
  // Browser extensions inject scripts/styles into every page: noise, not an app problem.
  if (EXTENSION_SCHEME.test(fields.blocked) || EXTENSION_SCHEME.test(fields.source)) return null;
  const directive = directiveOf(fields.effective || fields.violated);
  const blocked = blockedOf(fields.blocked);
  const out: CspViolation = {
    directive,
    blocked,
    document: pageLocation(fields.document),
    disposition: fields.disposition === 'report' ? 'report' : 'enforce',
  };
  const source = pageLocation(fields.source);
  if (source) out.source = source;
  const line = num(fields.line);
  if (line !== undefined) out.line = line;
  const column = num(fields.column);
  if (column !== undefined) out.column = column;
  const sample = sampleOf(fields.sample, directive, blocked);
  if (sample) out.sample = sample;
  return out;
}

/** Parses a report body of either format; anything malformed yields an empty list. */
export function parseCspReports(text: string): CspViolation[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const out: CspViolation[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw.slice(0, MAX_REPORTS_PER_BODY)) {
      if (!entry || typeof entry !== 'object') continue;
      const { type, body } = entry as { type?: unknown; body?: unknown };
      if (type !== 'csp-violation' || !body || typeof body !== 'object') continue;
      const b = body as Record<string, unknown>;
      const v = normalise({
        document: str(b.documentURL),
        blocked: str(b.blockedURL),
        effective: str(b.effectiveDirective),
        violated: str(b.violatedDirective),
        source: str(b.sourceFile),
        line: b.lineNumber,
        column: b.columnNumber,
        sample: str(b.sample),
        disposition: str(b.disposition),
      });
      if (v) out.push(v);
    }
    return out;
  }
  if (raw && typeof raw === 'object' && 'csp-report' in raw) {
    const r = (raw as { 'csp-report': unknown })['csp-report'];
    if (!r || typeof r !== 'object') return [];
    const b = r as Record<string, unknown>;
    const v = normalise({
      document: str(b['document-uri']),
      blocked: str(b['blocked-uri']),
      effective: str(b['effective-directive']),
      violated: str(b['violated-directive']),
      source: str(b['source-file']),
      line: b['line-number'],
      column: b['column-number'],
      sample: str(b['script-sample']),
      disposition: str(b.disposition),
    });
    if (v) out.push(v);
  }
  return out;
}

export interface CspLogDecision {
  log: boolean;
  /** Identical reports suppressed since this one was last logged. */
  repeats: number;
  /** Reports of any kind dropped by the per-minute log cap since the last logged one. */
  dropped: number;
}

/**
 * Per-process dedupe + sampling: an identical violation is logged once per window (the next log
 * line carries how often it repeated meanwhile), and at most `maxPerMinute` lines are written per
 * minute overall. Memory is bounded by `maxKeys`.
 */
export class CspReportLog {
  private readonly seen = new Map<string, { until: number; repeats: number }>();
  private minute = 0;
  private loggedThisMinute = 0;
  private dropped = 0;
  private readonly options: { windowMs: number; maxKeys: number; maxPerMinute: number };
  private readonly now: () => number;

  // No parameter properties: the unit tests run with Node's type stripping.
  constructor(
    options: { windowMs: number; maxKeys: number; maxPerMinute: number } = {
      windowMs: 10 * 60_000,
      maxKeys: 500,
      maxPerMinute: 30,
    },
    now: () => number = Date.now,
  ) {
    this.options = options;
    this.now = now;
  }

  record(v: CspViolation): CspLogDecision {
    const t = this.now();
    const key = [v.disposition, v.directive, v.blocked, v.document, v.source ?? '', v.sample ?? '']
      .join('|')
      .slice(0, 600);
    const entry = this.seen.get(key);
    if (entry && entry.until > t) {
      entry.repeats += 1;
      return { log: false, repeats: 0, dropped: this.dropped };
    }
    const minute = Math.floor(t / 60_000);
    if (minute !== this.minute) {
      this.minute = minute;
      this.loggedThisMinute = 0;
    }
    if (this.loggedThisMinute >= this.options.maxPerMinute) {
      this.dropped += 1;
      return { log: false, repeats: 0, dropped: this.dropped };
    }
    this.loggedThisMinute += 1;
    const repeats = entry?.repeats ?? 0;
    const dropped = this.dropped;
    this.dropped = 0;
    this.seen.delete(key);
    this.evict(t);
    this.seen.set(key, { until: t + this.options.windowMs, repeats: 0 });
    return { log: true, repeats, dropped };
  }

  get size(): number {
    return this.seen.size;
  }

  private evict(t: number): void {
    if (this.seen.size < this.options.maxKeys) return;
    for (const [key, entry] of this.seen) if (entry.until <= t) this.seen.delete(key);
    // Still full: drop the oldest entries (Map keeps insertion order).
    for (const key of this.seen.keys()) {
      if (this.seen.size < this.options.maxKeys) break;
      this.seen.delete(key);
    }
  }
}
