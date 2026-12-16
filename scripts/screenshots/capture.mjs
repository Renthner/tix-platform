// Captures the documentation screenshots (docs/img/*.webp) from a running demo stack.
// Normally called by run.mjs; against a stack kept with SHOTS_KEEP=1 it also runs on its own:
//
//   node scripts/screenshots/capture.mjs <state.json> [name ...]
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(root, 'docs/img');
// sharp is a dependency of packages/core (not of the repository root).
const sharp = createRequire(join(root, 'packages/core/package.json'))('sharp');

const log = (msg) => console.log(`[shots] ${msg}`);

export async function login(page, { adminEmail, adminPassword }) {
  await page.goto('/admin/login');
  await page.locator('input[type=email]').fill(adminEmail);
  await page.locator('input[type=password]').fill(adminPassword);
  await page.locator('button[type=submit]').click();
  await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30_000 });
}

/**
 * Saves a PNG screenshot as WebP. Pictures wider than `maxWidth` are scaled down; the quality
 * drops in steps until the file is below `maxBytes`.
 */
async function save(png, name, { maxWidth = 2400, maxBytes = 300_000 } = {}) {
  const file = join(OUT, `${name}.webp`);
  let quality = 82;
  let width = maxWidth;
  for (;;) {
    const img = sharp(png);
    const meta = await img.metadata();
    await img
      .resize({ width: Math.min(meta.width, width), withoutEnlargement: true })
      .webp({ quality, effort: 6, smartSubsample: true })
      .toFile(file);
    const size = statSync(file).size;
    if (size <= maxBytes || quality <= 60) {
      log(`${name}.webp ${Math.round(size / 1024)} KB (q${quality}, ≤${width}px)`);
      return;
    }
    if (quality > 70) quality -= 6;
    else width = Math.round(width * 0.85);
  }
}

const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const phone = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

/** Hides things that would only distract in a picture (dev overlays, toasts). */
const QUIET_CSS = `
  nextjs-portal, [data-nextjs-toast], [data-sonner-toaster] { display: none !important; }
  *, *::before, *::after { transition: none !important; animation-duration: 0s !important; caret-color: transparent !important; }
`;

async function settle(page, ms = 600) {
  await page.addStyleTag({ content: QUIET_CSS }).catch(() => undefined);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready).catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function shoot(page, name, opts = {}) {
  await settle(page, opts.wait);
  const png = opts.locator
    ? await opts.locator.screenshot()
    : await page.screenshot({ fullPage: opts.fullPage ?? false, clip: opts.clip });
  await save(png, name, opts);
}

async function seatChart(page) {
  await page.locator('g[data-seat]').first().waitFor({ state: 'attached', timeout: 30_000 });
  await page.locator('[data-realtime="connected"]').waitFor({ state: 'attached', timeout: 30_000 });
}

/**
 * Ids of `count` free neighbouring seats of a price category, in the row nearest to `rowLabel`
 * (ties: the run closest to the middle of the row). Read from the database of the stack.
 */
async function freeRun(page, psql, slug, category, count, rowLabel = 'A') {
  // Seats held in other carts (e.g. by an earlier run) carry no data-seat attribute.
  const clickable = new Set(
    await page.$$eval('g[data-seat]', (els) => els.map((e) => e.getAttribute('data-seat'))),
  );
  const out = psql(`
    SELECT r.label, s.row_id, s.position, s.id
    FROM events e
    JOIN seats s ON s.seat_map_id = e.seat_map_id AND s.removed_at IS NULL
    JOIN seat_map_rows r ON r.id = s.row_id
    JOIN price_categories pc ON pc.id = s.price_category_id
    WHERE e.slug = '${slug}' AND pc.name = '${category}' AND s.block_reason IS NULL
      AND NOT s.is_wheelchair_space AND NOT s.is_companion_seat
      AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.seat_id = s.id
                      AND oi.status IN ('PENDING', 'CONFIRMED'))
    ORDER BY s.row_id, s.position`);
  const rows = new Map();
  for (const line of out.split('\n').filter(Boolean)) {
    const [label, rowId, pos, id] = line.split('|');
    if (!clickable.has(id)) continue;
    if (!rows.has(rowId)) rows.set(rowId, { label, seats: [] });
    rows.get(rowId).seats.push({ pos: Number(pos), id });
  }
  const runs = [];
  for (const { label, seats } of rows.values()) {
    const max = Math.max(...seats.map((x) => x.pos));
    for (let i = 0; i + count <= seats.length; i += 1) {
      const run = seats.slice(i, i + count);
      if (run.at(-1).pos - run[0].pos !== count - 1) continue;
      // Orphan-seat rule: never leave exactly one free seat next to the selection.
      const free = new Set(seats.map((x) => x.pos));
      const gap = (from, step) => {
        let n = 0;
        while (free.has(from + step * (n + 1))) n += 1;
        return n;
      };
      if (gap(run[0].pos, -1) === 1 || gap(run.at(-1).pos, 1) === 1) continue;
      const mid = (run[0].pos + run.at(-1).pos) / 2;
      runs.push({
        ids: run.map((x) => x.id),
        score:
          Math.abs(label.charCodeAt(0) - rowLabel.charCodeAt(0)) * 100 + Math.abs(mid - max / 2),
      });
    }
  }
  runs.sort((a, b) => a.score - b.score);
  if (!runs.length) throw new Error(`no ${count} free seats of ${category} in ${slug}`);
  return runs[0].ids;
}

async function clickSeats(page, ids) {
  for (const id of ids) {
    await page.locator(`g[data-seat="${id}"]`).click({ force: true });
    await page.waitForTimeout(300);
  }
}

/** A second visitor holds a few seats, so the plan shows seats "in another cart". */
async function otherVisitorHolds(anon, psql, slug, category, count, row) {
  const page = await anon(desktop);
  await page.goto(`/events/${slug}`);
  await seatChart(page);
  await clickSeats(page, await freeRun(page, psql, slug, category, count, row));
  return page;
}

async function cartWithSeats(anon, psql, opts = desktop) {
  const page = await anon(opts);
  await page.goto('/events/starcatchers-3');
  await seatChart(page);
  await clickSeats(page, await freeRun(page, psql, 'starcatchers-3', 'Category 1', 3, 'D'));
  await page.getByRole('button', { name: 'Continue to cart' }).click();
  await page.waitForURL(/\/cart/);
  return page;
}

/** Headless Chromium needs software WebGL for the 3D view. */
export const GL_ARGS = [
  '--use-gl=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
];

/** Waits until the 3D scene has loaded its models and drawn a few frames. */
async function wait3dReady(page) {
  await page.locator('canvas').first().waitFor({ timeout: 90_000 });
  await page.waitForLoadState('networkidle', { timeout: 90_000 }).catch(() => undefined);
  await page.waitForTimeout(12_000);
}

async function open3dHall(page) {
  await page.getByRole('button', { name: '3D view of the hall' }).click();
  await wait3dReady(page);
}

const eventId = (hooks, slug) => hooks.psql(`SELECT id FROM events WHERE slug = '${slug}'`);

const SHOTS = {
  // ─── Shop ────────────────────────────────────────────────────────────────
  async 'shop-start'({ anon }) {
    const page = await anon({ ...desktop, viewport: { width: 1440, height: 1060 } });
    await page.goto('/');
    await shoot(page, 'shop-start');
  },
  async 'shop-event'({ anon, hooks }) {
    await otherVisitorHolds(anon, hooks.psql, 'starcatchers-3', 'Category 1', 4, 'C');
    const page = await anon(desktop);
    await page.goto('/events/starcatchers-3');
    await seatChart(page);
    await shoot(page, 'shop-event', { wait: 1500 });
  },
  async 'shop-seat-selection'({ anon, hooks }) {
    await otherVisitorHolds(anon, hooks.psql, 'starcatchers-3', 'Category 2', 5, 'K');
    const page = await anon({ ...desktop, viewport: { width: 1440, height: 1000 } });
    await page.goto('/events/starcatchers-3');
    await seatChart(page);
    await clickSeats(page, await freeRun(page, hooks.psql, 'starcatchers-3', 'Premium', 2, 'C'));
    const plan = page.locator('[data-testid="seat-chart"], section:has(g[data-seat])').first();
    await plan.scrollIntoViewIfNeeded().catch(() => undefined);
    await shoot(page, 'shop-seat-selection', { wait: 1500 });
  },
  async 'shop-cart'({ anon, hooks }) {
    const page = await cartWithSeats(anon, hooks.psql, {
      ...desktop,
      viewport: { width: 1440, height: 1000 },
    });
    // A second event in the same cart (one order for several events).
    await page.goto('/events/jazz-on-the-quay');
    await seatChart(page);
    await clickSeats(
      page,
      await freeRun(page, hooks.psql, 'jazz-on-the-quay', 'Category 2', 2, 'J'),
    );
    await page.getByRole('button', { name: 'Continue to cart' }).click();
    await page.waitForURL(/\/cart/);
    const tariff = page.getByLabel(/^Tariff for /).nth(1);
    const options = await tariff
      .locator('option')
      .allTextContents()
      .catch(() => []);
    const reduced = options.find((o) => /Reduced/.test(o));
    if (reduced) await tariff.selectOption({ label: reduced }).catch(() => undefined);
    await page.waitForTimeout(1500);
    await shoot(page, 'shop-cart');
  },
  async 'shop-checkout'({ anon, hooks }) {
    const page = await cartWithSeats(anon, hooks.psql, {
      ...desktop,
      viewport: { width: 1440, height: 1100 },
    });
    await page.getByRole('link', { name: /Proceed to checkout/i }).click();
    await page.waitForURL(/\/checkout/);
    await page.locator('#co-first').fill('Robin');
    await page.locator('#co-last').fill('Example');
    await page.locator('#co-email').fill('robin@example.org');
    await page.locator('#co-phone').fill('+49 30 23125 042');
    await page.locator('#co-street').fill('Kaistraße 3');
    await page.locator('#co-zip').fill('24999');
    await page.locator('#co-city').fill('Lindenhafen');
    // Bank transfer chosen, terms accepted: the payment choice and a ready submit button.
    await page.locator('label:has(input[name="method"])', { hasText: 'Bank transfer' }).click();
    await page.locator('#co-terms').check();
    await settle(page, 800);
    // A viewport tall enough for the whole form down to the payment method card (no scrolling:
    // the translucent sticky header would show scrolled content behind it).
    const methods = page.locator('fieldset:has(input[name="method"])');
    await page.evaluate(() => window.scrollTo(0, 0));
    const box = await methods.boundingBox();
    await page.setViewportSize({ width: 1440, height: Math.ceil(box.y + box.height + 64) });
    await shoot(page, 'shop-checkout', { wait: 800 });
  },
  async 'shop-mobile'({ anon }) {
    const page = await anon(phone);
    await page.goto('/');
    await shoot(page, 'shop-mobile', { wait: 1500, maxWidth: 780 });
  },
  async 'shop-admission'({ anon }) {
    const page = await anon(desktop);
    await page.goto('/events/neon-harbour-night');
    const list = page.getByTestId('admission-ticket-list');
    await list.waitFor({ timeout: 30_000 });
    const plus = list.getByRole('button', { name: /increase|more|\+/i }).first();
    if (await plus.isVisible().catch(() => false)) {
      await plus.click();
      await page.waitForTimeout(300);
      await plus.click();
    }
    await shoot(page, 'shop-admission', { wait: 1200 });
  },
  // ─── Admin ───────────────────────────────────────────────────────────────
  async 'admin-dashboard'({ admin }) {
    const page = await admin(desktop);
    await page.goto('/admin');
    await shoot(page, 'admin-dashboard', { wait: 2500, fullPage: true });
  },
  async 'admin-dashboard-de'({ admin }) {
    const page = await admin(desktop);
    await page.goto('/de/admin');
    await shoot(page, 'admin-dashboard-de', { wait: 2500, fullPage: true });
  },
  async 'admin-statistics'({ admin }) {
    const page = await admin(desktop);
    await page.goto('/admin/statistics');
    // Header, filters, key figures and the two timeline charts.
    await shoot(page, 'admin-statistics', {
      wait: 2500,
      fullPage: true,
      clip: { x: 0, y: 0, width: 1440, height: 1240 },
    });
  },
  async 'admin-statistics-insights'({ admin }) {
    const page = await admin(desktop);
    await page.goto('/admin/statistics');
    await settle(page, 2500);
    // From "Customer preferences" down to the weekday / hour heat map.
    const top = await page.getByRole('heading', { name: 'Customer preferences' }).boundingBox();
    const end = await page.getByText('When do customers buy?').boundingBox();
    const y = Math.round(top.y + (await page.evaluate(() => window.scrollY)) - 8);
    const bottom = Math.round(end.y + (await page.evaluate(() => window.scrollY)) + 300);
    await shoot(page, 'admin-statistics-insights', {
      fullPage: true,
      clip: { x: 240, y, width: 1200, height: bottom - y },
    });
  },
  async 'admin-pricing'({ admin, hooks }) {
    const page = await admin(desktop);
    await page.goto(`/admin/events/${eventId(hooks, 'starcatchers-2')}/pricing`);
    await shoot(page, 'admin-pricing', { wait: 1500 });
  },
  async 'admin-checkin'({ admin, hooks }) {
    const page = await admin(desktop);
    await page.goto(`/admin/events/${eventId(hooks, 'starcatchers-1')}/check-in`);
    await shoot(page, 'admin-checkin', { wait: 1500 });
  },
  async 'admin-scanners'({ admin }) {
    const page = await admin(desktop);
    await page.goto('/admin/scanners');
    await shoot(page, 'admin-scanners', { wait: 1500 });
  },
  async 'admin-order-detail'({ admin, hooks }) {
    const id = hooks.psql(
      `SELECT o.id FROM orders o JOIN order_items oi ON oi.order_id = o.id
       WHERE o.status = 'PAID' AND o.payment_method = 'BANK_TRANSFER' AND o.locale = 'en'
       GROUP BY o.id HAVING count(DISTINCT oi.event_id) > 1 ORDER BY count(*) DESC, o.id LIMIT 1`,
    );
    // Tall enough for the ticket tables and the order totals below them.
    const page = await admin({ ...desktop, viewport: { width: 1440, height: 1180 } });
    await page.goto(`/admin/orders/${id}`);
    await shoot(page, 'admin-order-detail', { wait: 1500 });
  },
  async 'admin-email-editor'({ admin }) {
    const page = await admin(desktop);
    await page.goto('/admin/email-templates/PAYMENT_RECEIVED_TICKETS/en');
    await shoot(page, 'admin-email-editor', { wait: 2500 });
  },
  async 'admin-seat-editor'({ admin, hooks }) {
    // The event's own plan copy: seats carry the category colours there.
    const id = hooks.psql(`SELECT seat_map_id FROM events WHERE slug = 'jazz-on-the-quay'`);
    const page = await admin(desktop);
    await page.goto(`/admin/seat-maps/${id}`);
    await page.locator('canvas').first().waitFor({ timeout: 30_000 });
    await shoot(page, 'admin-seat-editor', { wait: 3000 });
  },
  async 'admin-ticket-designer'({ admin, hooks }) {
    const page = await admin(desktop);
    await page.goto(`/admin/events/${eventId(hooks, 'starcatchers-1')}/ticket`);
    await page.getByRole('link', { name: 'Edit design' }).click();
    await page.waitForURL(/ticket-templates\//);
    await page.locator('canvas').first().waitFor({ timeout: 30_000 });
    await settle(page, 2000);
    // Select the event title on the canvas: the properties panel shows its settings.
    const box = await page.locator('canvas').first().boundingBox();
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.6);
    await shoot(page, 'admin-ticket-designer', { wait: 1000 });
  },
  async 'ticket-pdf'({ admin, anon, hooks }) {
    const id = hooks.psql(
      `SELECT o.id FROM orders o JOIN order_items oi ON oi.order_id = o.id
       JOIN events e ON e.id = oi.event_id JOIN price_categories pc ON pc.id = oi.price_category_id
       WHERE o.status = 'PAID' AND o.locale = 'en' AND e.slug = 'starcatchers-1'
         AND o.channel = 'ONLINE'
       ORDER BY pc.sort_order, o.id LIMIT 1`,
    );
    const page = await admin(desktop);
    const res = await page.request.get(`/api/admin/orders/${id}/tickets`);
    if (!res.ok()) throw new Error(`ticket PDF: HTTP ${res.status()}`);
    const pdf = (await res.body()).toString('base64');
    // Rasterise page 1 with pdf.js (loaded from the jsDelivr CDN) in a blank page.
    const view = await anon({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
    await view.setContent(
      '<!doctype html><body style="margin:0;background:#fff"><canvas id="c"></canvas></body>',
    );
    await view.evaluate(async (data) => {
      const base = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/';
      const pdfjs = await import(base + 'pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const doc = await pdfjs.getDocument({ data: bytes }).promise;
      const p = await doc.getPage(1);
      const viewport = p.getViewport({ scale: 1100 / p.getViewport({ scale: 1 }).width });
      const canvas = document.getElementById('c');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await p.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    }, pdf);
    const png = await view.locator('#c').screenshot();
    await save(png, 'ticket-pdf', { maxWidth: 1100 });
  },
  async 'shop-dark'({ anon, state }) {
    const page = await anon(desktop);
    await page.context().addCookies([{ name: 'tix_theme', value: 'dark', url: state.base }]);
    await page.goto('/events/jazz-on-the-quay');
    await seatChart(page);
    await shoot(page, 'shop-dark', { wait: 1500 });
  },
  // ─── 3D seat view (software WebGL: see GL_ARGS) ──────────────────────────
  async 'shop-3d-hall'({ anon }) {
    const page = await anon({ ...desktop, viewport: { width: 1440, height: 900 } });
    await page.goto('/events/starcatchers-3');
    await seatChart(page);
    await open3dHall(page);
    await shoot(page, 'shop-3d-hall', { wait: 1000 });
  },
  async 'shop-3d-seat'({ anon, hooks }) {
    const page = await anon({ ...desktop, viewport: { width: 1440, height: 900 } });
    await page.goto('/events/starcatchers-3');
    await seatChart(page);
    await clickSeats(page, await freeRun(page, hooks.psql, 'starcatchers-3', 'Category 1', 2, 'D'));
    await page
      .getByRole('button', { name: /^View from the seat/ })
      .first()
      .click();
    await wait3dReady(page);
    await shoot(page, 'shop-3d-seat', { wait: 1000 });
  },
  async 'shop-3d-mobile'({ anon, hooks }) {
    const page = await anon(phone);
    await page.goto('/events/starcatchers-3');
    await seatChart(page);
    await clickSeats(page, await freeRun(page, hooks.psql, 'starcatchers-3', 'Category 2', 2, 'H'));
    await page
      .getByRole('button', { name: /^View from the seat/ })
      .first()
      .click();
    await wait3dReady(page);
    await shoot(page, 'shop-3d-mobile', { wait: 1000 });
  },
  async 'admin-view3d'({ admin, hooks }) {
    const mapId = hooks.psql(`SELECT id FROM seat_maps WHERE kind = 'TEMPLATE' LIMIT 1`);
    const page = await admin({ ...desktop, viewport: { width: 1440, height: 1000 } });
    await page.goto(`/admin/seat-maps/${mapId}/view3d`);
    await page.locator('canvas').first().waitFor({ timeout: 60_000 });
    await wait3dReady(page);
    await shoot(page, 'admin-view3d', { fullPage: false, wait: 1000 });
  },
  // Last: turns the waiting room on for one event (threshold 1 active shopper).
  async 'waiting-room'({ anon, hooks }) {
    hooks.queueOn();
    await new Promise((r) => setTimeout(r, 3000));
    const first = await anon(desktop);
    await first.goto('/events/starcatchers-2');
    await seatChart(first);
    const page = await anon(desktop);
    await page.goto('/events/starcatchers-2');
    await page
      .getByText(/your position/i)
      .first()
      .waitFor({ timeout: 30_000 });
    await shoot(page, 'waiting-room', { wait: 2000 });
  },
};

export async function capture(browser, state, hooks = {}) {
  const only = new Set(state.only ?? []);
  const contexts = [];
  const anon = async (opts) => {
    const ctx = await browser.newContext({ baseURL: state.base, locale: 'en-GB', ...opts });
    contexts.push(ctx);
    return ctx.newPage();
  };
  let adminState = null;
  const admin = async (opts) => {
    if (!adminState) {
      const ctx = await browser.newContext({ baseURL: state.base, locale: 'en-GB' });
      const page = await ctx.newPage();
      await login(page, state);
      adminState = await ctx.storageState();
      await ctx.close();
    }
    const ctx = await browser.newContext({
      baseURL: state.base,
      locale: 'en-GB',
      storageState: adminState,
      ...opts,
    });
    contexts.push(ctx);
    return ctx.newPage();
  };
  for (const [name, fn] of Object.entries(SHOTS)) {
    if (only.size && !only.has(name)) continue;
    try {
      await fn({ anon, admin, state, hooks });
    } finally {
      while (contexts.length)
        await contexts
          .pop()
          .close()
          .catch(() => undefined);
    }
  }
}

// Standalone: node capture.mjs <state.json> [name ...]
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { chromium } = await import('@playwright/test');
  const [stateFile, ...only] = process.argv.slice(2);
  const st = JSON.parse(readFileSync(stateFile, 'utf8'));
  const psql = (sql) =>
    spawnSync(
      'docker',
      [
        ...st.composeArgs,
        'exec',
        '-T',
        'postgres',
        'psql',
        '-U',
        'tix',
        '-d',
        'tix',
        '-At',
        '-c',
        sql,
      ],
      { encoding: 'utf8' },
    ).stdout.trim();
  const queueOn = () =>
    spawnSync(
      'pnpm',
      ['--filter', '@tix/core', 'exec', 'tsx', join(root, 'scripts/screenshots/seed-demo.mts')],
      {
        cwd: root,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: {
          ...process.env,
          DATABASE_URL: st.databaseUrl,
          REDIS_URL: st.redisUrl,
          APP_ENCRYPTION_KEYS: st.secrets.encryptionKeys,
          SHOTS_PHASE: 'queue',
          SHOTS_QUEUE_SLUG: 'starcatchers-2',
        },
      },
    );
  const browser = await chromium.launch({ args: GL_ARGS });
  try {
    await capture(browser, { base: st.base, ...st.secrets, only }, { psql, queueOn });
  } finally {
    await browser.close();
  }
}
