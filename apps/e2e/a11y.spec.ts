import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { AUTH_FILE, clickableSeatIds, clickSeat, EVENT_SLUG, openEvent } from './helpers';

/**
 * Automated accessibility checks (target WCAG 2.2 AA) of the shop and a representative set of
 * admin pages, in the light and the dark theme:
 * - full axe scan (WCAG 2.0/2.1/2.2 A + AA and best practice); serious / critical findings fail,
 *   moderate / minor ones are logged,
 * - structure axe does not enforce: one `h1`, no skipped heading levels, landmarks, title, lang,
 * - reflow at 320×256 CSS px (WCAG 1.4.10), visible focus in forced-colours mode (2.4.7),
 * - a few behaviours not covered by seat-accessibility.spec.ts / shop.spec.ts.
 *
 * Runs in its own `a11y` project after `admin`: it uses what the earlier specs created (the
 * admission event `e2e-fair` of admission.spec.ts, the passed-on ticket of
 * ticket-self-service.spec.ts). Shop pages are opened in anonymous contexts, admin pages signed in.
 */

type Theme = 'light' | 'dark';
const THEMES: Theme[] = ['light', 'dark'];
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:18090';
const ANONYMOUS = { cookies: [], origins: [] };
const ADMISSION_SLUG = 'e2e-fair';
const ADMISSION_TITLE = 'E2E Fair';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/**
 * Not inspected by axe (same documented allow-list as theme.spec.ts): iframes (e-mail preview,
 * ticket preview), admin-authored start page HTML and the e-mail surface that shows the real
 * e-mail.
 */
const AXE_EXCLUDE = ['iframe', '.tix-start-custom', '.tix-email-surface'];

/** Author content (rich text, custom HTML) is not held to the page's heading outline. */
const AUTHOR_CONTENT = '.rich-text, .tix-rt, .tix-start-custom, .tix-email-surface';

async function setTheme(context: BrowserContext, theme: Theme): Promise<void> {
  await context.addCookies([{ name: 'tix_theme', value: theme, url: BASE_URL }]);
}

async function settle(page: Page): Promise<void> {
  // Not `networkidle`: the live pages keep polling / holding sockets.
  await page.waitForLoadState('load');
  await page.waitForTimeout(1000);
}

const isDark = (page: Page) =>
  page.evaluate(() => document.documentElement.classList.contains('dark'));

interface ScanResult {
  failures: string[];
  notes: string[];
}

async function axeScan(page: Page): Promise<ScanResult> {
  // One `exclude` call per selector: an array would be read as a path through nested iframes.
  const builder = new AxeBuilder({ page }).withTags(TAGS);
  for (const selector of AXE_EXCLUDE) builder.exclude(selector);
  const result = await builder.analyze();
  const describe = (v: (typeof result.violations)[number]) =>
    v.nodes.map(
      (n) =>
        `${v.id} [${v.impact}]: ${n.target.join(' ')} - ${(n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 200)}`,
    );
  return {
    failures: result.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .flatMap(describe),
    notes: result.violations
      .filter((v) => v.impact !== 'serious' && v.impact !== 'critical')
      .flatMap(describe),
  };
}

/**
 * `standalone`: pages outside the shop / admin layout (the branded 404 page) – only `main` is
 * required there, no header / footer / navigation.
 */
type Area = 'shop' | 'admin' | 'standalone';

/** Page structure that axe does not enforce (or only as a moderate best practice). */
async function structureProblems(page: Page, area: Area): Promise<string[]> {
  const problems = await page.evaluate((authorContent) => {
    const out: string[] = [];
    const rendered = (el: Element) =>
      !el.closest(authorContent) &&
      !el.closest('[aria-hidden="true"], [hidden], [inert]') &&
      (el as HTMLElement).checkVisibility?.() !== false;
    const h1 = [...document.querySelectorAll('h1, [role="heading"][aria-level="1"]')].filter(
      rendered,
    );
    if (h1.length !== 1) out.push(`expected exactly one h1, found ${h1.length}`);
    let previous = 0;
    for (const el of document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')) {
      if (!rendered(el)) continue;
      const level = Number(
        el.getAttribute('aria-level') ?? (/^H(\d)$/.exec(el.tagName)?.[1] || '2'),
      );
      if (previous && level > previous + 1) {
        const text = (el.textContent ?? '').trim().slice(0, 40);
        out.push(`heading level skipped: h${previous} -> h${level} "${text}"`);
      }
      previous = level;
    }
    const mains = document.querySelectorAll('main, [role="main"]');
    if (mains.length !== 1) out.push(`expected exactly one main landmark, found ${mains.length}`);
    if (!document.title.trim()) out.push('empty document title');
    if (!/^(en|de)\b/.test(document.documentElement.lang))
      out.push(`html lang is "${document.documentElement.lang}"`);
    return out;
  }, AUTHOR_CONTENT);
  const landmarks: [string, Parameters<Page['getByRole']>[0]][] =
    area === 'shop'
      ? [
          ['banner', 'banner'],
          ['contentinfo', 'contentinfo'],
          ['navigation', 'navigation'],
        ]
      : area === 'admin'
        ? [['navigation', 'navigation']]
        : [];
  for (const [name, role] of landmarks) {
    if ((await page.getByRole(role).count()) === 0) problems.push(`no ${name} landmark`);
  }
  return problems;
}

/** Everything that is checked on every scanned page. */
async function checkPage(
  page: Page,
  label: string,
  theme: Theme,
  area: Area,
  found: string[],
  notes: string[],
): Promise<void> {
  await settle(page);
  expect(await isDark(page), `${label} theme`).toBe(theme === 'dark');
  const scan = await axeScan(page);
  found.push(...scan.failures.map((v) => `${label} ${v}`));
  notes.push(...scan.notes.map((v) => `${label} ${v}`));
  // The structure does not depend on the theme: checked once.
  if (theme === 'light') {
    found.push(...(await structureProblems(page, area)).map((v) => `${label} ${v}`));
  }
}

/** Logs the non-failing findings (moderate / minor) so they show up in the run log. */
function logNotes(scope: string, notes: string[]): void {
  console.log(`[a11y] ${scope}: ${notes.length} moderate/minor findings`);
  for (const n of [...new Set(notes)].slice(0, 40)) console.log(`[a11y]   ${n}`);
}

// ─── Fixtures created by earlier specs (read through the signed-in admin) ───────────────────────

let fixturePromise: Promise<{ holderTicket: string | null; admissionEventId: string }> | null =
  null;

function adminFixtures(browser: Browser) {
  fixturePromise ??= (async () => {
    const context = await browser.newContext({ storageState: AUTH_FILE });
    try {
      const page = await context.newPage();
      // The admission-only event of admission.spec.ts.
      await page.goto('/admin/events');
      const href = await page
        .locator('a[href^="/admin/events/"]', { hasText: ADMISSION_TITLE })
        .first()
        .getAttribute('href');
      const admissionEventId = /\/admin\/events\/([0-9a-f-]{36})/.exec(href ?? '')?.[1] ?? '';
      // The passed-on ticket of ticket-self-service.spec.ts: its test order links the holder page.
      let holderTicket: string | null = null;
      await page.goto('/admin/orders?tests=only');
      const orders = await page
        .locator('main a[href^="/admin/orders/"]')
        .evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('href') ?? ''))]);
      for (const order of orders.filter((h) => /\/admin\/orders\/[0-9a-f-]{36}$/.test(h))) {
        await page.goto(order);
        const link = page.locator('[data-slot="holder-ticket-link"]').first();
        if (await link.count()) {
          holderTicket = await link.getAttribute('href');
          break;
        }
      }
      return { holderTicket, admissionEventId };
    } finally {
      await context.close();
    }
  })();
  return fixturePromise;
}

/** Order page of an anonymous admission order (placed once, reused by later tests). */
let orderUrl: string | null = null;

async function placeAdmissionOrder(page: Page): Promise<string> {
  if (orderUrl) return orderUrl;
  await page.goto(`/events/${ADMISSION_SLUG}`);
  const list = page.getByTestId('admission-ticket-list');
  await expect(list).toBeVisible({ timeout: 30_000 });
  await list
    .getByRole('button', { name: /^One ticket more:/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: /Continue to cart/i })
    .first()
    .click();
  await page.waitForURL(/\/cart/);
  await page.getByRole('link', { name: /Proceed to checkout/i }).click();
  await page.waitForURL(/\/checkout/);
  await fillCheckout(page, 'Alex', 'Access');
  await page.locator('button[role=checkbox]').last().click({ force: true });
  await page.getByRole('button', { name: /Place binding order/i }).click();
  await page.waitForURL(/\/orders\//, { timeout: 30_000 });
  orderUrl = page.url();
  return orderUrl;
}

async function fillCheckout(page: Page, first: string, last: string): Promise<void> {
  await page.locator('#co-first').fill(first);
  await page.locator('#co-last').fill(last);
  await page.locator('#co-email').fill(`${first.toLowerCase()}.a11y@example.org`);
  await page.locator('#co-phone').fill('+49 123 4567890');
  await page.locator('#co-street').fill('Teststrasse 5');
  await page.locator('#co-zip').fill('12345');
  await page.locator('#co-city').fill('Testhausen');
  await page.getByRole('radio', { name: /Bank transfer/i }).check({ force: true });
}

/** Selects two seats of the demo event (no "Continue": the cart is opened directly). */
async function holdTwoSeats(page: Page): Promise<void> {
  await openEvent(page);
  const ids = await clickableSeatIds(page);
  for (const i of [140, 142]) {
    await clickSeat(page, ids[i]!);
    await page.waitForTimeout(400);
  }
  await expect(page.getByRole('listitem').filter({ hasText: /Row \S+ · Seat \S+/ })).toHaveCount(2);
}

const area = (path: string): Area => (path === '/no-such-page' ? 'standalone' : 'shop');

const SHOP_PAGES = [
  '/',
  `/events/${EVENT_SLUG}`,
  `/events/${ADMISSION_SLUG}`,
  '/cart',
  '/orders/lookup',
  '/account/login',
  '/account/register',
  '/account/forgot-password',
  '/cookies',
  '/waitlist/confirm?token=invalid',
  '/no-such-page',
];

// ─── Shop ─────────────────────────────────────────────────────────────────────────────────────────

test.describe('shop (anonymous)', () => {
  test.use({ storageState: ANONYMOUS });

  for (const theme of THEMES) {
    test(`${theme}: full axe scan and page structure`, async ({ page, browser }) => {
      test.setTimeout(240_000);
      const { holderTicket } = await adminFixtures(browser);
      expect(holderTicket, 'holder ticket link of ticket-self-service.spec.ts').toBeTruthy();
      await setTheme(page.context(), theme);
      const found: string[] = [];
      const notes: string[] = [];
      for (const path of SHOP_PAGES) {
        await page.goto(path);
        await checkPage(page, path, theme, area(path), found, notes);
      }
      // Seats in the cart: event page with a selection, then the filled cart and checkout.
      try {
        await holdTwoSeats(page);
        await checkPage(page, `/events/${EVENT_SLUG} (selection)`, theme, 'shop', found, notes);
        for (const path of ['/cart', '/checkout']) {
          await page.goto(path);
          await expect(page.locator('main')).toContainText(/€/);
          await checkPage(page, `${path} (filled)`, theme, 'shop', found, notes);
        }
      } finally {
        await page.request.delete('/api/cart');
      }
      // Order page (bank transfer instructions) and the ticket page of a passed-on ticket.
      const order = await placeAdmissionOrder(page);
      await page.goto(order);
      await checkPage(page, '/orders/<number>', theme, 'shop', found, notes);
      await page.goto(holderTicket!);
      await checkPage(page, '/tickets/<id>', theme, 'shop', found, notes);

      // Last: the German start page switches the locale (cookie) for the rest of the context.
      await page.goto('/de');
      await checkPage(page, '/de', theme, 'shop', found, notes);

      logNotes(`shop ${theme}`, notes);
      expect(found).toEqual([]);
    });
  }

  test('page titles differ between routes', async ({ page, browser }) => {
    const { holderTicket } = await adminFixtures(browser);
    expect(holderTicket, 'holder ticket link of ticket-self-service.spec.ts').toBeTruthy();
    const titles = new Map<string, string>();
    const paths = [
      '/',
      `/events/${EVENT_SLUG}`,
      `/events/${ADMISSION_SLUG}`,
      '/cart',
      '/orders/lookup',
      '/account/login',
      '/account/register',
      '/account/forgot-password',
      '/cookies',
      '/no-such-page',
      holderTicket!,
    ];
    for (const path of paths) {
      await page.goto(path);
      titles.set(path, await page.title());
    }
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const [path, title] of titles) {
      const other = seen.get(title);
      if (other) duplicates.push(`"${title}": ${other} and ${path}`);
      seen.set(title, path);
    }
    expect(duplicates).toEqual([]);
  });

  test('reflow: no horizontal scrolling at 320×256 CSS px (400 % zoom)', async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const { holderTicket } = await adminFixtures(browser);
    expect(holderTicket, 'holder ticket link of ticket-self-service.spec.ts').toBeTruthy();
    await page.setViewportSize({ width: 320, height: 256 });
    const order = await placeAdmissionOrder(page);
    const paths = [
      '/',
      `/events/${EVENT_SLUG}`,
      `/events/${ADMISSION_SLUG}`,
      '/cart',
      '/orders/lookup',
      '/account/login',
      '/account/register',
      '/cookies',
      '/no-such-page',
      order,
      holderTicket!,
    ];
    const overflowing: string[] = [];
    const measure = async (label: string) => {
      await settle(page);
      const result = await page.evaluate(() => {
        const root = document.documentElement;
        const width = root.clientWidth;
        if (root.scrollWidth <= width + 1) return null;
        // Name the widest offenders to make the failure actionable.
        const culprits = [...document.querySelectorAll('body *')]
          .filter((el) => el.getBoundingClientRect().right > width + 1)
          .filter((el) => el.checkVisibility())
          .slice(-3)
          .map((el) => {
            const cls = typeof el.className === 'string' ? el.className.slice(0, 60) : '';
            return `${el.tagName.toLowerCase()}.${cls} (${Math.round(el.getBoundingClientRect().right)}px)`;
          });
        return `scrollWidth ${root.scrollWidth} > ${width}: ${culprits.join(', ')}`;
      });
      if (result) overflowing.push(`${label}: ${result}`);
    };
    for (const path of paths) {
      await page.goto(path);
      await measure(path);
    }
    // Filled cart and checkout.
    try {
      await holdTwoSeats(page);
      await measure(`/events/${EVENT_SLUG} (selection)`);
      for (const path of ['/cart', '/checkout']) {
        await page.goto(path);
        await measure(`${path} (filled)`);
      }
    } finally {
      await page.request.delete('/api/cart');
    }
    expect(overflowing).toEqual([]);
  });

  test('forced colours: keyboard focus stays visible (outline, seat focus ring)', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ forcedColors: 'active' });
    const invisible: string[] = [];
    /** Tabs through the page and checks the outline of every focused control. */
    const tabThrough = async (label: string, stops: number) => {
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
      const seen = new Set<string>();
      for (let i = 0; i < stops; i += 1) {
        await page.keyboard.press('Tab');
        const focus = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          return {
            key: `${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? ''}`,
            seat: el.hasAttribute('data-seat-nav'),
            outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0,
          };
        });
        if (!focus || focus.seat) break;
        if (seen.has(focus.key)) continue;
        seen.add(focus.key);
        if (!focus.outline) invisible.push(`${label}: ${focus.key}`);
      }
      expect(seen.size, `${label}: focusable controls reached`).toBeGreaterThan(3);
    };

    // Links, buttons and inputs.
    await page.goto('/account/login');
    await settle(page);
    await tabThrough('/account/login', 25);
    await page.goto('/orders/lookup');
    await settle(page);
    await tabThrough('/orders/lookup', 25);

    // The seating plan: controls up to the first seat, whose focus ring is its own SVG overlay.
    await openEvent(page);
    await page
      .locator('main')
      .first()
      .click({ position: { x: 1, y: 1 }, force: true });
    await tabThrough(`/events/${EVENT_SLUG}`, 60);
    expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-seat-nav'))).toBe(
      true,
    );
    const ring = await page.evaluate(() => {
      const el = document.querySelector(
        '[data-testid="seat-focus-indicator"] .tix-seat-focus-ring',
      );
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { display: cs.display, width: parseFloat(cs.strokeWidth), stroke: cs.stroke };
    });
    expect(ring?.display).not.toBe('none');
    expect(ring?.width ?? 0).toBeGreaterThan(0);
    expect(ring?.stroke).not.toBe('none');
    expect(invisible).toEqual([]);
  });

  test('checkout: submitting without accepting the terms focuses the checkbox and lists it', async ({
    page,
  }) => {
    try {
      await holdTwoSeats(page);
      await page.goto('/checkout');
      await expect(page.locator('#co-first')).toBeVisible();
      await fillCheckout(page, 'Terry', 'Terms');
      const submit = page.getByRole('button', { name: /Place binding order/i });
      // Never disabled: what is missing is reported on submit.
      await expect(submit).toBeEnabled();
      await submit.focus();
      await page.keyboard.press('Enter');
      // The first (here: only) problem gets the focus, the summary lists it with a link.
      const summary = page.getByTestId('checkout-error-summary');
      await expect(summary).toBeVisible();
      await expect(page.locator('#co-terms')).toBeFocused();
      await expect(page.locator('#co-terms')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('#co-terms')).toHaveAttribute('aria-describedby', 'co-terms-error');
      // The summary links to the field.
      await page.locator('#co-first').focus();
      await summary.locator('a[href="#co-terms"]').click();
      await expect(page.locator('#co-terms')).toBeFocused();
      await expect(page).toHaveURL(/\/checkout/);
    } finally {
      await page.request.delete('/api/cart');
    }
  });

  test('theme menu: Escape closes it and returns the focus to its button', async ({ page }) => {
    await page.goto('/');
    const toggle = page.getByTestId('theme-switcher');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitemradio').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitemradio')).toHaveCount(0);
    await expect(toggle).toBeFocused();
  });
});

// ─── Waiting room: access code form (temporary VIP-only mode on the admission event) ────────────

test.describe('waiting room (access code)', () => {
  test('VIP-only event: labelled code field, error announced and linked, axe in both themes', async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const { admissionEventId } = await adminFixtures(browser);
    expect(admissionEventId, 'admission event of admission.spec.ts').toBeTruthy();
    const settings = `/admin/events/${admissionEventId}/waiting-room`;
    const useGlobal = page.getByRole('switch').first();
    const save = async () => {
      // A server action: wait for its POST round trip.
      const saved = page.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url().includes('/waiting-room'),
      );
      await page.getByRole('button', { name: 'Save', exact: true }).first().click();
      expect((await saved).status()).toBeLessThan(400);
    };
    await page.goto(settings);
    const inherited = (await useGlobal.getAttribute('aria-checked')) === 'true';
    try {
      if (inherited) await useGlobal.click();
      await page.locator('input[name="mode"][value="VIP_CODE_ONLY"]').check();
      await save();

      const found: string[] = [];
      const notes: string[] = [];
      for (const theme of THEMES) {
        const context = await browser.newContext({ storageState: ANONYMOUS });
        try {
          await setTheme(context, theme);
          const anon = await context.newPage();
          const field = anon.getByLabel('Access code', { exact: true });
          await expect(async () => {
            await anon.goto(`/events/${ADMISSION_SLUG}`);
            await expect(field).toBeVisible({ timeout: 5_000 });
          }).toPass({ timeout: 45_000 });
          await checkPage(anon, 'access code form', theme, 'shop', found, notes);

          if (theme === 'light') {
            // Too short: reported on submit (the button is never disabled), focus back in the field.
            await field.fill('AB');
            await anon.getByRole('button', { name: 'Unlock', exact: true }).click();
            const error = anon.locator('form [role="alert"]');
            await expect(error).toBeVisible();
            await expect(field).toBeFocused();
            await expect(field).toHaveAttribute('aria-invalid', 'true');
            const errorId = await error.getAttribute('id');
            expect(await field.getAttribute('aria-describedby')).toContain(errorId!);
            // A wrong code: the server's answer is announced the same way.
            await field.fill('WRONG-CODE-42');
            await anon.keyboard.press('Enter');
            await expect(error).toBeVisible();
            await expect(error).not.toHaveText('');
            await expect(field).toHaveAttribute('aria-invalid', 'true');
            await checkPage(anon, 'access code form (error)', theme, 'shop', found, notes);
          }
        } finally {
          await context.close();
        }
      }
      logNotes('waiting room', notes);
      expect(found).toEqual([]);
    } finally {
      await page.goto(settings);
      if (inherited) {
        if ((await useGlobal.getAttribute('aria-checked')) !== 'true') await useGlobal.click();
      } else {
        await page.locator('input[name="mode"][value="OFF"]').check();
      }
      await save();
    }
  });
});

// ─── Admin ────────────────────────────────────────────────────────────────────────────────────────

/** A representative set: lists, details, forms with tabs, settings, the dashboard. */
async function adminPages(page: Page): Promise<string[]> {
  const paths = [
    '/admin',
    '/admin/orders',
    '/admin/customers',
    '/admin/events',
    '/admin/banking/transactions',
    '/admin/box-office',
    '/admin/email-templates',
    '/admin/statistics',
    '/admin/settings/general',
    '/admin/settings/checkout',
  ];
  await page.goto('/admin/events');
  const event = await page
    .locator('a[href^="/admin/events/"]', { hasText: 'Demo Concert' })
    .first()
    .getAttribute('href');
  if (event) {
    paths.push(event, `${event}/pricing`, `${event}/shop-page`, `${event}/waiting-room`);
  }
  await page.goto('/admin/orders');
  const order = await page.locator('main a[href^="/admin/orders/"]').first().getAttribute('href');
  if (order) paths.push(order);
  return paths;
}

test.describe('admin', () => {
  for (const theme of THEMES) {
    test(`${theme}: full axe scan and page structure`, async ({ page }) => {
      test.setTimeout(300_000);
      await setTheme(page.context(), theme);
      const found: string[] = [];
      const notes: string[] = [];
      const pages = await adminPages(page);
      expect(pages.length).toBeGreaterThan(12);
      for (const path of pages) {
        await page.goto(path);
        await checkPage(page, path, theme, 'admin', found, notes);
      }
      logNotes(`admin ${theme}`, notes);
      expect(found).toEqual([]);
    });
  }

  test('sign-in page (anonymous): axe in both themes and structure', async ({ browser }) => {
    const found: string[] = [];
    const notes: string[] = [];
    for (const theme of THEMES) {
      const context = await browser.newContext({ storageState: ANONYMOUS });
      try {
        await setTheme(context, theme);
        const page = await context.newPage();
        await page.goto('/admin/login');
        await settle(page);
        expect(await isDark(page)).toBe(theme === 'dark');
        const scan = await axeScan(page);
        found.push(...scan.failures.map((v) => `/admin/login ${theme} ${v}`));
        notes.push(...scan.notes.map((v) => `/admin/login ${v}`));
        const problems = await page.evaluate(() => {
          const out: string[] = [];
          if (document.querySelectorAll('h1').length !== 1) out.push('expected one h1');
          if (document.querySelectorAll('main').length !== 1) out.push('expected one main');
          if (!document.title.trim()) out.push('empty title');
          return out;
        });
        found.push(...problems.map((p) => `/admin/login ${p}`));
      } finally {
        await context.close();
      }
    }
    logNotes('admin login', notes);
    expect(found).toEqual([]);
  });

  test('dialog: Escape closes it and returns the focus to the button that opened it', async ({
    page,
  }) => {
    await page.goto('/admin/events');
    const event = await page
      .locator('a[href^="/admin/events/"]', { hasText: 'Demo Concert' })
      .first()
      .getAttribute('href');
    await page.goto(`${event}/pricing`);
    const opener = page.getByRole('button', { name: 'New category' });
    const dialog = page.getByRole('dialog');
    // Retried until hydration has attached the handler.
    await expect(async () => {
      if (!(await dialog.isVisible())) {
        await opener.focus();
        await page.keyboard.press('Enter');
      }
      await expect(dialog).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    // The focus is inside the dialog while it is open.
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test('seat plan editor: single-key shortcuts only in the editor and can be switched off (2.1.4)', async ({
    page,
  }) => {
    await page.goto('/admin/events');
    const event = await page
      .locator('a[href^="/admin/events/"]', { hasText: 'Demo Concert' })
      .first()
      .getAttribute('href');
    await page.goto(`${event}/seating`);
    await page.getByRole('link', { name: 'Open seating editor' }).click();
    await page.waitForURL('**/admin/seat-maps/**');
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 30_000 });
    const zoom = page.locator('span', { hasText: /^\d+%$/ }).first();
    await expect(zoom).toBeVisible();
    const pressPlus = async () => {
      await page.locator('body').press('+');
      await page.waitForTimeout(300);
    };
    try {
      // On: "+" zooms in.
      const before = await zoom.textContent();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await pressPlus();
      await expect(zoom).not.toHaveText(before!);
      // Off (the help panel's switch, stored per browser): "+" does nothing.
      await page.evaluate(() =>
        window.localStorage.setItem('tix.seatEditor.singleKeyShortcuts', 'off'),
      );
      const zoomed = await zoom.textContent();
      await pressPlus();
      await expect(zoom).toHaveText(zoomed!);
    } finally {
      await page.evaluate(() =>
        window.localStorage.removeItem('tix.seatEditor.singleKeyShortcuts'),
      );
    }
  });
});
