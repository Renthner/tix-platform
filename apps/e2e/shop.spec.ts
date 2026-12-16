import { expect, test, type Page } from '@playwright/test';
import {
  clickableSeatIds,
  clickSeat,
  EVENT_SLUG,
  openEvent,
  waitRealtimeConnected,
} from './helpers';

// Seat ranges per test, so that held seats of one test never disturb another.
const MANUAL = [40, 41];
const REALTIME = [200, 201];
const ORDER = [300, 301];
const BFCACHE = [250];

test('home lists the demo event', async ({ page }) => {
  await page.goto('/');
  const link = page.locator(`a[href*="/events/${EVENT_SLUG}"]`).first();
  await expect(link).toBeVisible();
  await expect(page.getByText('Demo Concert').first()).toBeVisible();
});

test('event page renders the seating chart', async ({ page }) => {
  await openEvent(page);
  await expect(page.getByRole('heading', { name: 'Demo Concert' }).first()).toBeVisible();
  expect((await clickableSeatIds(page)).length).toBeGreaterThan(100);
});

test('manual seat clicks select seats', async ({ page }) => {
  await openEvent(page);
  const ids = await clickableSeatIds(page);
  for (const [n, i] of MANUAL.entries()) {
    await clickSeat(page, ids[i]!);
    // The selection list ("Stalls · Row C · Seat 4") grows with every click.
    await expect(page.getByRole('listitem').filter({ hasText: /Row \S+ · Seat \S+/ })).toHaveCount(
      n + 1,
    );
  }
  await expect(page.getByText('Your selection', { exact: true })).toBeVisible();
  await expect(page.getByText(/^2 \/ \d+$|^2 selected$/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Continue to cart/i })).toBeEnabled();
});

test('a held seat shows up as "in another cart" in a second browser within 10 s', async ({
  browser,
}) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  try {
    const pa = await a.newPage();
    const pb = await b.newPage();
    await openEvent(pa);
    await openEvent(pb);
    // Browser B must be subscribed before browser A holds seats, otherwise the delta is lost.
    await waitRealtimeConnected(pa);
    await waitRealtimeConnected(pb);
    const ids = await clickableSeatIds(pb);
    const held = REALTIME.map((i) => ids[i]!);
    for (const id of held) await clickSeat(pa, id);
    for (const id of held) {
      // Taken seats lose their click target (`data-seat`) in the other browser.
      await expect(pb.locator(`g[data-seat="${id}"]`)).toHaveCount(0, { timeout: 10_000 });
      await expect(pa.locator(`g[data-seat="${id}"]`)).toHaveCount(1);
    }
  } finally {
    await a.close();
    await b.close();
  }
});

test('back/forward cache: the live connection closes on pagehide and resyncs on pageshow', async ({
  page,
}) => {
  await openEvent(page);
  await waitRealtimeConnected(page);
  const live = page.locator('[data-realtime]');
  // Page put into the bfcache: the socket is closed (an open one keeps the page out of it).
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  );
  await expect(live).toHaveAttribute('data-realtime', 'connecting');
  // An intentional close shows no "live updates interrupted" notice (it appears after 5 s).
  await page.waitForTimeout(5_500);
  await expect(page.getByText(/Live updates interrupted/)).toHaveCount(0);
  // Restored: reconnect, rejoin the seat room and refetch the availability (missed deltas).
  const resync = page.waitForRequest((r) => r.url().includes('/availability'));
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(live).toHaveAttribute('data-realtime', 'connected', { timeout: 15_000 });
  await resync;
  // Manual seat clicks keep working after the restore.
  const ids = await clickableSeatIds(page);
  await clickSeat(page, ids[BFCACHE[0]!]!);
  await expect(page.getByRole('listitem').filter({ hasText: /Row \S+ · Seat \S+/ })).toHaveCount(1);
});

async function selectSeats(page: Page, range: number[]) {
  await openEvent(page);
  const ids = await clickableSeatIds(page);
  for (const i of range) {
    await clickSeat(page, ids[i]!);
    await page.waitForTimeout(400);
  }
}

test('cart: reservation timer and tariff change; checkout by bank transfer creates an order', async ({
  page,
}) => {
  await selectSeats(page, ORDER);
  await page.getByRole('button', { name: /Continue to cart/i }).click();
  await page.waitForURL(/\/cart/);

  // The reservation countdown (m:ss) is visible in the header.
  await expect(
    page
      .locator('header')
      .getByText(/\d{1,2}:\d{2}/)
      .first(),
  ).toBeVisible();

  // Switch the tariff of the first seat (native select, named per item).
  const tariff = page.getByLabel(/^Tariff for /).first();
  const before = (await page.locator('main').innerText()).match(/€\s?[\d.,]+|[\d.,]+\s?€/g);
  expect(await tariff.locator('option').count()).toBeGreaterThan(1);
  await tariff.selectOption({ index: 1 });
  await expect
    .poll(async () => (await page.locator('main').innerText()).match(/€\s?[\d.,]+|[\d.,]+\s?€/g))
    .not.toEqual(before);

  await page.getByRole('link', { name: /Proceed to checkout/i }).click();
  await page.waitForURL(/\/checkout/);

  await page.locator('#co-first').fill('Eva');
  await page.locator('#co-last').fill('E2E');
  await page.locator('#co-email').fill('eva.e2e@example.org');
  await page.locator('#co-phone').fill('+49 123 4567890');
  await page.locator('#co-street').fill('Teststrasse 1');
  await page.locator('#co-zip').fill('12345');
  await page.locator('#co-city').fill('Testhausen');
  await page.getByRole('radio', { name: /Bank transfer/i }).check({ force: true });
  await page.locator('button[role=checkbox]').last().click({ force: true });
  await page.getByRole('button', { name: /Place binding order/i }).click();

  await page.waitForURL(/\/orders\//, { timeout: 30_000 });
  await expect(page.getByText(/TIX-\d{4}-\d+-\d/).first()).toBeVisible();
  await expect(page.getByText('DE89 3704 0044 0532 0130 00').first()).toBeVisible();

  // Calendar + directions: .ics download (text/calendar), Google Calendar, Google Maps.
  const calendar = page.locator('[data-slot="order-calendar"]');
  await expect(calendar).toBeVisible();
  const ics = await calendar
    .getByRole('link', { name: /Add to calendar/i })
    .first()
    .getAttribute('href');
  expect(ics).toMatch(/\/api\/orders\/[0-9a-f-]{36}\/calendar\.ics\?/);
  const icsResponse = await page.request.get(ics!);
  expect(icsResponse.status()).toBe(200);
  expect(icsResponse.headers()['content-type']).toContain('text/calendar');
  const body = await icsResponse.text();
  expect(body).toContain('BEGIN:VEVENT');
  expect(body).toMatch(/DTSTART:\d{8}T\d{6}Z/);
  expect(body).toContain('SUMMARY:');
  await expect(calendar.getByRole('link', { name: /Google Calendar/i }).first()).toHaveAttribute(
    'href',
    /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/,
  );
  await expect(calendar.getByRole('link', { name: /Directions/i }).first()).toHaveAttribute(
    'href',
    /google\.com\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/,
  );
  // A tampered token is refused.
  const bad = await page.request.get(ics!.replace(/t=[^&]+/, 't=invalid'));
  expect(bad.status()).toBe(404);
});
