import { expect, test } from '@playwright/test';
import { collectCsp, EVENT_SLUG } from './helpers';

// Every page must load without CSP violations and uncaught exceptions.
const SHOP_PAGES = ['/', `/events/${EVENT_SLUG}`, '/cart', '/de', `/de/events/${EVENT_SLUG}`];
const ADMIN_PAGES = [
  '/admin',
  '/admin/events',
  '/admin/orders',
  '/admin/venues',
  '/admin/ticket-templates',
  '/admin/email-templates',
  '/admin/banking',
  '/admin/settings',
  '/admin/scanners',
  '/admin/settings/waitingRoom',
  '/admin/box-office',
  '/de/admin',
];

for (const path of [...SHOP_PAGES, ...ADMIN_PAGES]) {
  test(`no CSP violation or page error on ${path}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(`console: ${m.text()}`);
    });
    const violations = await collectCsp(page);
    const res = await page.goto(path);
    expect(res?.status(), `status of ${path}`).toBeLessThan(400);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(500);
    expect([...errors, ...(await violations())]).toEqual([]);
  });
}

test('pages announce the CSP report endpoint', async ({ page }) => {
  const res = await page.goto('/');
  const headers = res!.headers();
  const csp = headers['content-security-policy'] ?? '';
  expect(csp).toContain('report-uri /api/csp-report');
  expect(csp).toMatch(/script-src [^;]*'report-sample'/);
  expect(csp).toMatch(/media-src 'self' https:/);
  // Trusted Types are not even report-only yet: Next.js' own client code writes to DOM sinks.
  expect(headers['content-security-policy-report-only']).toBeUndefined();
});

test('the CSP report endpoint accepts both formats, checks type and size', async ({
  playwright,
  baseURL,
}) => {
  const api = await playwright.request.newContext({ baseURL });
  const legacy = await api.post('/api/csp-report', {
    headers: { 'content-type': 'application/csp-report' },
    data: JSON.stringify({
      'csp-report': {
        'document-uri': `${baseURL}/orders/TIX-2026-000001-1?token=x`,
        'effective-directive': 'img-src',
        'blocked-uri': 'https://e2e.invalid/a.png?x=1',
      },
    }),
  });
  expect(legacy.status()).toBe(204);
  const modern = await api.post('/api/csp-report', {
    headers: { 'content-type': 'application/reports+json' },
    data: JSON.stringify([
      { type: 'csp-violation', body: { documentURL: `${baseURL}/`, blockedURL: 'inline' } },
    ]),
  });
  expect(modern.status()).toBe(204);
  const garbage = await api.post('/api/csp-report', {
    headers: { 'content-type': 'application/json' },
    data: 'not json',
  });
  expect(garbage.status()).toBe(204);
  const wrongType = await api.post('/api/csp-report', {
    headers: { 'content-type': 'text/plain' },
    data: '{}',
  });
  expect(wrongType.status()).toBe(415);
  const tooLarge = await api.post('/api/csp-report', {
    headers: { 'content-type': 'application/csp-report' },
    data: JSON.stringify({ 'csp-report': { 'script-sample': 'x'.repeat(20_000) } }),
  });
  expect(tooLarge.status()).toBe(413);
  await api.dispose();
});

test('Clear-Site-Data "cache" only after a sign-out flag, never cookies or storage', async ({
  playwright,
  baseURL,
}) => {
  const api = await playwright.request.newContext({ baseURL });
  const plain = await api.post('/api/session/clear-site-data');
  expect(plain.status()).toBe(204);
  expect(plain.headers()['clear-site-data']).toBeUndefined();
  const flagged = await api.post('/api/session/clear-site-data', {
    headers: { cookie: 'tix_csd=1' },
  });
  expect(flagged.status()).toBe(204);
  expect(flagged.headers()['clear-site-data']).toBe('"cache"');
  expect(flagged.headers()['set-cookie']).toMatch(/tix_csd=;/);
  const crossSite = await api.post('/api/session/clear-site-data', {
    headers: { cookie: 'tix_csd=1', 'sec-fetch-site': 'cross-site' },
  });
  expect(crossSite.status()).toBe(403);
  expect(crossSite.headers()['clear-site-data']).toBeUndefined();
  await api.dispose();
});
