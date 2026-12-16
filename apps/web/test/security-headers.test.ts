// CSP builder (reporting, media-src), CSP violation report parsing / dedupe and the Secure cookie
// rule (run via `pnpm --filter @tix/web test`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CSP_REPORT_MAX_BYTES,
  CspReportLog,
  isCspReportContentType,
  parseCspReports,
  type CspViolation,
} from '../src/lib/csp-report.ts';
import { secureCookies } from '../src/lib/secure-cookies.ts';
import { CSP_REPORT_PATH, buildCsp, reportingEndpoints } from '../src/server/csp.ts';

const NONCE = 'bm9uY2U=';
const HTTPS = { APP_URL: 'https://tickets.example.org', NODE_ENV: 'production' };
const HTTP = { APP_URL: 'http://localhost:8080', NODE_ENV: 'production' };

function directives(csp: string): Map<string, string> {
  return new Map(
    csp.split(';').map((d) => {
      const [name, ...rest] = d.trim().split(/\s+/);
      return [name!, rest.join(' ')];
    }),
  );
}

test('CSP: report-sample, media-src https:, reporting directives over https', () => {
  const d = directives(buildCsp(NONCE, HTTPS));
  assert.match(d.get('script-src')!, /'nonce-bm9uY2U=' 'strict-dynamic' 'report-sample'/);
  assert.equal(d.get('media-src'), "'self' https:");
  assert.equal(d.get('img-src'), "'self' data: blob: https:");
  assert.equal(d.get('report-uri'), CSP_REPORT_PATH);
  assert.equal(d.get('report-to'), 'csp');
  assert.ok(d.has('upgrade-insecure-requests'));
  assert.equal(reportingEndpoints(HTTPS), `csp="${CSP_REPORT_PATH}"`);
});

test('CSP: plain http keeps report-uri only (Reporting API needs a secure context)', () => {
  const d = directives(buildCsp(NONCE, HTTP));
  assert.equal(d.get('report-uri'), CSP_REPORT_PATH);
  assert.equal(d.has('report-to'), false);
  assert.equal(d.has('upgrade-insecure-requests'), false);
  assert.equal(reportingEndpoints(HTTP), null);
});

test('CSP follows X-Forwarded-Proto https like the cookies (TLS ends at a trusted proxy)', () => {
  const d = directives(buildCsp(NONCE, HTTP, 'https'));
  assert.equal(d.get('report-to'), 'csp');
  assert.ok(d.has('upgrade-insecure-requests'));
  assert.equal(reportingEndpoints(HTTP, 'https'), `csp="${CSP_REPORT_PATH}"`);
  assert.equal(reportingEndpoints(HTTP, 'http'), null);
  assert.equal(directives(buildCsp(NONCE, HTTP, 'http')).has('report-to'), false);
});

test('report content types', () => {
  assert.ok(isCspReportContentType('application/csp-report'));
  assert.ok(isCspReportContentType('application/reports+json; charset=utf-8'));
  assert.ok(isCspReportContentType('application/json'));
  assert.equal(isCspReportContentType('text/plain'), false);
  assert.equal(isCspReportContentType(null), false);
  assert.ok(CSP_REPORT_MAX_BYTES <= 64 * 1024);
});

test('legacy report-uri body is minimised (no query, ids masked, no policy)', () => {
  const [v, ...rest] = parseCspReports(
    JSON.stringify({
      'csp-report': {
        'document-uri': 'https://tickets.example.org/de/orders/TIX-2026-000123-4?token=secret#x',
        referrer: 'https://mail.example/inbox?user=jane',
        'violated-directive': 'script-src-elem',
        'effective-directive': 'script-src-elem',
        'original-policy': "script-src 'nonce-SECRET'",
        'blocked-uri': 'https://evil.example/x.js?session=abc',
        'source-file': 'https://tickets.example.org/_next/static/chunks/0a1b.js?v=1',
        'line-number': 12,
        'column-number': 4,
        'script-sample': 'alert(1)',
        disposition: 'enforce',
      },
    }),
  );
  assert.equal(rest.length, 0);
  assert.deepEqual(v, {
    directive: 'script-src-elem',
    blocked: 'https://evil.example',
    document: 'https://tickets.example.org/de/orders/:id',
    source: 'https://tickets.example.org/_next/static/chunks/:id',
    line: 12,
    column: 4,
    sample: 'alert(1)',
    disposition: 'enforce',
  } satisfies CspViolation);
  const text = JSON.stringify(v);
  for (const leaked of ['secret', 'SECRET', 'jane', 'session', 'TIX-2026']) {
    assert.equal(text.includes(leaked), false, leaked);
  }
});

test('Reporting API body: csp-violation entries only, trusted-types samples dropped', () => {
  const list = parseCspReports(
    JSON.stringify([
      {
        type: 'csp-violation',
        url: 'https://tickets.example.org/',
        user_agent: 'Mozilla/5.0 (X11; Linux) Jane/1.0',
        body: {
          documentURL: 'https://tickets.example.org/events/summer-gala',
          blockedURL: 'trusted-types-sink',
          effectiveDirective: 'require-trusted-types-for',
          sample: 'Element innerHTML|<p>Jane Doe, jane@example.org</p>',
          disposition: 'report',
        },
      },
      {
        type: 'csp-violation',
        body: {
          documentURL: 'https://tickets.example.org/',
          blockedURL: 'inline',
          effectiveDirective: 'script-src-elem',
          sample: `console.log("${'x'.repeat(100)}")`,
          disposition: 'enforce',
        },
      },
      {
        type: 'csp-violation',
        body: {
          documentURL: 'https://tickets.example.org/',
          blockedURL: 'chrome-extension://abc/inject.js',
          effectiveDirective: 'script-src-elem',
        },
      },
      { type: 'deprecation', body: { id: 'x' } },
      'garbage',
    ]),
  );
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], {
    directive: 'require-trusted-types-for',
    blocked: 'trusted-types-sink',
    document: 'https://tickets.example.org/events/summer-gala',
    disposition: 'report',
  });
  assert.equal(list[1]!.blocked, 'inline');
  assert.equal(list[1]!.sample!.length, 40);
  assert.equal(JSON.stringify(list).includes('Jane'), false);
});

test('malformed bodies yield no reports', () => {
  assert.deepEqual(parseCspReports('not json'), []);
  assert.deepEqual(parseCspReports('{"csp-report": 5}'), []);
  assert.deepEqual(parseCspReports('null'), []);
  assert.deepEqual(parseCspReports('{"other": {}}'), []);
});

const VIOLATION: CspViolation = {
  directive: 'img-src',
  blocked: 'https://cdn.example',
  document: 'https://tickets.example.org/',
  disposition: 'enforce',
};

test('dedupe: identical reports are logged once per window, then with the repeat count', () => {
  let now = 1_000_000;
  const log = new CspReportLog({ windowMs: 60_000, maxKeys: 10, maxPerMinute: 100 }, () => now);
  assert.deepEqual(log.record(VIOLATION), { log: true, repeats: 0, dropped: 0 });
  assert.equal(log.record(VIOLATION).log, false);
  assert.equal(log.record(VIOLATION).log, false);
  assert.equal(log.record({ ...VIOLATION, directive: 'media-src' }).log, true);
  now += 61_000;
  assert.deepEqual(log.record(VIOLATION), { log: true, repeats: 2, dropped: 0 });
});

test('sampling: at most maxPerMinute lines per minute, the next line reports the dropped count', () => {
  let now = 0;
  const log = new CspReportLog({ windowMs: 1_000, maxKeys: 100, maxPerMinute: 2 }, () => now);
  const v = (i: number) => ({ ...VIOLATION, document: `https://tickets.example.org/p${i}` });
  assert.equal(log.record(v(1)).log, true);
  assert.equal(log.record(v(2)).log, true);
  assert.equal(log.record(v(3)).log, false);
  assert.equal(log.record(v(4)).log, false);
  now += 60_000;
  assert.deepEqual(log.record(v(5)), { log: true, repeats: 0, dropped: 2 });
});

test('dedupe memory is bounded', () => {
  let now = 0;
  const log = new CspReportLog({ windowMs: 600_000, maxKeys: 5, maxPerMinute: 1_000 }, () => now);
  for (let i = 0; i < 50; i++) {
    log.record({ ...VIOLATION, document: `https://tickets.example.org/p${i}` });
    now += 1;
  }
  assert.ok(log.size <= 5);
});

test('Secure cookies: APP_URL https or X-Forwarded-Proto https; plain http stays without', () => {
  assert.equal(secureCookies('https://tickets.example.org'), true);
  assert.equal(secureCookies('https://tickets.example.org', 'http'), true);
  assert.equal(secureCookies('http://localhost:8080', 'https'), true);
  assert.equal(secureCookies('http://localhost:8080', 'HTTPS, http'), true);
  assert.equal(secureCookies('http://localhost:8080', 'http'), false);
  assert.equal(secureCookies('http://localhost:8080', null), false);
  assert.equal(secureCookies(undefined, undefined), false);
  assert.equal(secureCookies('http://localhost:8080', 'https-ish'), false);
});
