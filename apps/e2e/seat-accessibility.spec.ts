import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { clickableSeatIds, clickSeat, openEvent } from './helpers';

// Accessible seat selection: keyboard-only use of the plan, the list alternative, axe with the
// focus inside the chart. Runs in the anonymous `shop` project (English UI).

const SELECTION_ITEM = /Row \S+ · Seat \S+/;

/** Presses Tab until a seat of the plan has focus (the zoom buttons come first). */
async function tabIntoChart(page: Page): Promise<void> {
  await page
    .locator('main')
    .first()
    .click({ position: { x: 1, y: 1 }, force: true });
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab');
    const onSeat = await page.evaluate(() => document.activeElement?.hasAttribute('data-seat-nav'));
    if (onSeat) return;
  }
  throw new Error('Tab never reached a seat of the plan');
}

const activeSeat = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return {
      id: el?.getAttribute('data-seat-nav') ?? null,
      selectable: el?.hasAttribute('data-seat') ?? false,
      label: el?.getAttribute('aria-label') ?? '',
      pressed: el?.getAttribute('aria-pressed') ?? null,
    };
  });

/** Moves right along the row until the focused seat can be selected (some seats are blocked). */
async function arrowToSelectableSeat(page: Page): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    if ((await activeSeat(page)).selectable) return;
    await page.keyboard.press('ArrowRight');
  }
  throw new Error('no selectable seat found by arrow keys');
}

test.describe('accessible seat selection', () => {
  test('keyboard only: Tab into the plan, arrows, Enter selects, Space releases, Escape leaves', async ({
    page,
  }) => {
    await openEvent(page);
    await tabIntoChart(page);

    // Exactly one roving tab stop.
    expect(await page.locator('[data-seat-nav][tabindex="0"]').count()).toBe(1);

    // Accessible name: place, category + price, state.
    const first = await activeSeat(page);
    expect(first.label).toMatch(/Row \S+, Seat \S+/);
    expect(first.label).toMatch(/(available|not available|selected)$/);
    expect(first.label).toMatch(/\d/); // price

    // Visible focus ring (dark ring on the light sheet): one shared overlay, centred on the seat.
    const ring = await page.evaluate(() => {
      const el = document.querySelector(
        '[data-testid="seat-focus-indicator"] .tix-seat-focus-ring',
      );
      const seat = document.activeElement?.closest('[data-seat-nav]');
      if (!el || !seat) return null;
      const cs = getComputedStyle(el);
      const a = el.getBoundingClientRect();
      const b = seat.getBoundingClientRect();
      return {
        display: cs.display,
        stroke: cs.stroke,
        offset: Math.hypot(
          a.x + a.width / 2 - (b.x + b.width / 2),
          a.y + a.height / 2 - (b.y + b.height / 2),
        ),
      };
    });
    expect(ring?.display).not.toBe('none');
    expect(ring?.stroke).toBe('rgb(17, 24, 39)');
    expect(ring?.offset).toBeLessThan(3);

    // Arrow keys move the focus (and the tab stop) to a neighbouring seat.
    await page.keyboard.press('ArrowRight');
    const moved = await activeSeat(page);
    expect(moved.id).not.toBe(first.id);
    expect(await page.locator('[data-seat-nav][tabindex="0"]').count()).toBe(1);
    await page.keyboard.press('ArrowLeft');
    expect((await activeSeat(page)).id).toBe(first.id);
    await page.keyboard.press('ArrowDown');
    const below = await activeSeat(page);
    expect(below.id).not.toBe(first.id);
    await page.keyboard.press('ArrowUp');
    expect((await activeSeat(page)).id).toBe(first.id);
    await page.keyboard.press('End');
    const end = (await activeSeat(page)).id;
    expect(end).not.toBe(first.id);
    await page.keyboard.press('Home');
    expect((await activeSeat(page)).id).toBe(first.id);

    // Enter selects: the seat lands in "Your selection" and is announced.
    await arrowToSelectableSeat(page);
    const target = await activeSeat(page);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listitem').filter({ hasText: SELECTION_ITEM })).toHaveCount(1);
    await expect(page.getByRole('status').filter({ hasText: /selected\./ })).toBeAttached();
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'))).toBe(
      'true',
    );
    expect((await activeSeat(page)).id).toBe(target.id);

    // Space releases it again.
    await page.keyboard.press(' ');
    await expect(page.getByRole('listitem').filter({ hasText: SELECTION_ITEM })).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /released\./ })).toBeAttached();

    // Escape leaves the plan (focus goes to the list toggle before it).
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('seat-view-toggle')).toBeFocused();
  });

  test('arrow keys cross block boundaries; Ctrl+Home / Ctrl+End; standing area is a control', async ({
    page,
  }) => {
    await openEvent(page);
    await tabIntoChart(page);
    const sectionOf = async () => ((await activeSeat(page)).label.split(', ')[0] ?? '').trim();

    // Ctrl+Home / Ctrl+End: first and last seat of the whole plan (different blocks).
    await page.keyboard.press('Control+End');
    const lastSection = await sectionOf();
    const lastId = (await activeSeat(page)).id;
    await page.keyboard.press('Control+Home');
    const firstSection = await sectionOf();
    const firstId = (await activeSeat(page)).id;
    expect(lastId).not.toBe(firstId);
    expect(lastSection).not.toBe(firstSection);

    // Only arrow keys: keep going down until the block changes.
    let crossed = false;
    for (let i = 0; i < 40 && !crossed; i += 1) {
      await page.keyboard.press('ArrowDown');
      crossed = (await sectionOf()) !== firstSection;
    }
    expect(crossed).toBe(true);
    const second = await sectionOf();
    expect(second).not.toBe(firstSection);
    // ...and back up again with the arrow key.
    for (let i = 0; i < 40 && (await sectionOf()) !== firstSection; i += 1) {
      await page.keyboard.press('ArrowUp');
    }
    expect(await sectionOf()).toBe(firstSection);

    // Select a seat in the second block using only the keyboard.
    await page.keyboard.press('Control+Home');
    for (let i = 0; i < 40 && (await sectionOf()) === firstSection; i += 1) {
      await page.keyboard.press('ArrowDown');
    }
    expect(await sectionOf()).toBe(second);
    await arrowToSelectableSeat(page);
    expect(await sectionOf()).toBe(second);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listitem').filter({ hasText: SELECTION_ITEM })).toHaveCount(1);
    await expect(page.getByRole('status').filter({ hasText: /selected\./ })).toBeAttached();
    await page.keyboard.press(' ');
    await expect(page.getByRole('listitem').filter({ hasText: SELECTION_ITEM })).toHaveCount(0);

    // The standing area is reachable (Page Down) as a button and opens its quantity panel.
    for (let i = 0; i < 6; i += 1) {
      if ((await activeSeat(page)).label.startsWith('Standing area')) break;
      await page.keyboard.press('PageDown');
    }
    const standing = await page.evaluate(() => {
      const el = document.activeElement;
      return { id: el?.getAttribute('data-seat-nav') ?? '', role: el?.getAttribute('role') };
    });
    expect(standing.id.startsWith('ga:')).toBe(true);
    expect(standing.role).toBe('button');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Standing tickets')).toBeVisible();
  });

  test('axe: no serious violations with the keyboard focus inside the chart', async ({ page }) => {
    await openEvent(page);
    await tabIntoChart(page);
    await page.keyboard.press('ArrowRight');
    const result = await new AxeBuilder({ page })
      .include('[data-realtime]')
      .include('aside')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const serious = result.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
    expect(serious).toEqual([]);
  });

  test('list view: filter, select a seat, stays in sync with the plan', async ({ page }) => {
    await openEvent(page);
    await page.getByTestId('seat-view-toggle').click();
    await expect(page.getByTestId('seat-view-toggle')).toHaveText(/Show plan/);
    // The plan is hidden from assistive technology while the list is shown.
    await expect(page.locator('[data-seat-nav]').first()).toBeHidden();

    // Category filter narrows the list; "all" shows more.
    const sections = page.getByTestId('seat-list-section');
    await expect(sections.first()).toBeVisible();
    await sections.first().locator('summary').click();
    const seatButtons = page.locator('[data-seat-list]');
    await expect(seatButtons.first()).toBeVisible();
    const all = await seatButtons.count();
    const options = await page
      .getByLabel('Category', { exact: true })
      .locator('option')
      .allTextContents();
    expect(options.length).toBeGreaterThan(2);
    await page
      .getByRole('region', { name: 'Seat list' })
      .getByLabel('Category', { exact: true })
      .selectOption({ index: 1 });
    await expect.poll(async () => seatButtons.count()).toBeLessThanOrEqual(all);
    await page
      .getByRole('region', { name: 'Seat list' })
      .getByLabel('Category', { exact: true })
      .selectOption({ index: 0 });

    // Wheelchair / companion seats are findable.
    const special = page.getByLabel('Wheelchair and companion seats only');
    if (await special.count()) {
      await special.check();
      await expect(page.locator('[data-seat-list]').first()).toHaveAttribute(
        'aria-label',
        /Wheelchair space|Companion seat/,
      );
      await special.uncheck();
    }

    // Select a seat through the list.
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    const seat = page.locator('[data-seat-list]').first();
    const id = await seat.getAttribute('data-seat-list');
    await expect(seat).toHaveAttribute('aria-label', /available$/);
    await seat.click();
    await expect(page.getByRole('listitem').filter({ hasText: SELECTION_ITEM })).toHaveCount(1);
    await expect(seat).toHaveAttribute('aria-pressed', 'true');

    // Back on the plan the same seat is selected.
    await page.getByTestId('seat-view-toggle').click();
    await expect(page.locator(`g[data-seat-nav="${id}"]`)).toHaveAttribute('aria-pressed', 'true');

    // And releasing it on the plan shows in the list.
    await page.getByTestId('seat-view-toggle').click();
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    await page.locator(`[data-seat-list="${id}"]`).click();
    await expect(page.getByRole('listitem').filter({ hasText: SELECTION_ITEM })).toHaveCount(0);
  });

  test('seat rule: persistent alert names the seats, "Show seats" focuses them in the list view', async ({
    page,
  }) => {
    await openEvent(page);
    await page.getByTestId('seat-view-toggle').click();
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    // Last row of the last block (no other spec holds seats there): selecting its second seat
    // leaves the first one alone at the row edge – the single-seat rule of the demo event.
    const row = page.locator('[data-seat-list]').last().locator('xpath=..');
    const second = row.locator('[data-seat-list]').nth(1);
    const lonely = await row.locator('[data-seat-list]').first().getAttribute('data-seat-list');
    await second.click();
    await expect(page.getByRole('listitem').filter({ hasText: SELECTION_ITEM })).toHaveCount(1);
    await page
      .getByRole('button', { name: /Continue to cart/i })
      .first()
      .click();

    // Persistent (not a toast) alert next to "Continue", naming the affected seats.
    const alert = page.getByTestId('seat-rule-alert');
    await expect(alert).toBeVisible();
    await expect(alert).toHaveAttribute('role', 'alert');
    await expect(alert).toContainText(/Affected: .*Seat \S+/);
    await page.waitForTimeout(5_000);
    await expect(alert).toBeVisible();
    await expect(page).toHaveURL(/\/events\//);

    // The seat is marked in the list (icon + accessible name), not by colour alone.
    const marked = page.locator(`[data-seat-list="${lonely}"]`);
    await expect(marked).toHaveAttribute('data-conflict', 'true');
    await expect(marked).toHaveAttribute('aria-label', /breaks a seat rule/);

    // "Show seats" moves the keyboard focus to the first affected seat.
    await alert.getByTestId('seat-rule-show').click();
    await expect(marked).toBeFocused();

    // Changing the selection clears the alert and the marks.
    await second.click();
    await expect(page.getByTestId('seat-rule-alert')).toHaveCount(0);
    await expect(marked).not.toHaveAttribute('data-conflict', 'true');
  });

  test('cart: removing an item keeps the focus in the cart and announces the new total', async ({
    page,
  }) => {
    await openEvent(page);
    const ids = await clickableSeatIds(page);
    for (const i of [260, 262]) {
      await clickSeat(page, ids[i]!);
      await page.waitForTimeout(400);
    }
    await expect(page.getByRole('listitem').filter({ hasText: SELECTION_ITEM })).toHaveCount(2);
    await page.goto('/cart');
    const removes = page.locator('[data-cart-remove]');
    await expect(removes).toHaveCount(2);
    // Every item has its own tariff control name.
    await expect(page.getByLabel(/^Tariff for .*Seat \S+/)).toHaveCount(2);

    await removes.first().focus();
    await page.keyboard.press('Enter');
    await expect(removes).toHaveCount(1);
    // Focus moved to the remaining item's remove button (not to <body>).
    await expect(removes.first()).toBeFocused();
    await expect(page.getByTestId('cart-announcement')).toContainText(/removed\. New total/);

    await page.keyboard.press('Enter');
    await expect(page.getByText('Your cart is empty.')).toBeVisible();
    await expect(page.getByText('Your cart is empty.')).toBeFocused();
    await expect(page.getByTestId('cart-announcement')).toContainText(/cart is now empty/);
  });

  test('reservation warning: "Keep my seats" restarts the timer of the whole cart', async ({
    page,
  }) => {
    // The browser clock jumps ahead to the warning; the server keeps real time.
    await page.clock.install();
    await openEvent(page);
    const ids = await clickableSeatIds(page);
    await clickSeat(page, ids[255]!);
    await expect(page.getByRole('listitem').filter({ hasText: SELECTION_ITEM })).toHaveCount(1);
    const cartBefore = await (await page.request.get('/api/cart')).json();
    expect(cartBefore.itemCount).toBe(1);
    expect(cartBefore.graceActive).toBe(false);

    await page.clock.fastForward('09:00');
    const warning = page.getByTestId('reservation-warning');
    await expect(warning).toBeVisible({ timeout: 15_000 });
    // The live region (role=alert) was mounted before it was filled.
    await expect(page.getByTestId('reservation-notices').getByRole('alert')).toContainText(
      'Your reservation ends soon',
    );
    // Repeated next to "Continue to cart" with the same button.
    await expect(page.getByTestId('reservation-inline').getByTestId('keep-seats')).toBeVisible();

    // Back to real (server) time before keeping: the server restarts the timer from ITS clock, so
    // with the browser still 9 minutes ahead the new expiry would lie inside the warning window
    // again and the warning would (correctly) come back right after the keep.
    await page.clock.setSystemTime(Date.now());
    const kept = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/cart/keep' && r.request().method() === 'POST',
    );
    await warning.getByTestId('keep-seats').click();
    const response = await kept;
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.expiresAt).toBeGreaterThanOrEqual(cartBefore.expiresAt);
    expect(body.extended).toBe(true);
    await expect(page.getByTestId('reservation-warning')).toHaveCount(0);
    await expect(page.getByTestId('reservation-notices').getByRole('status')).toContainText(
      /Your seats are reserved until/,
    );
    // ...and it stays gone (no re-warning for the new expiry after the follow-up refresh).
    await page.waitForTimeout(1_500);
    await expect(page.getByTestId('reservation-warning')).toHaveCount(0);
    const cartAfter = await (await page.request.get('/api/cart')).json();
    expect(cartAfter.expiresAt).toBe(body.expiresAt);
    expect(cartAfter.itemCount).toBe(1);

    // Expired pass on a queue-free event: keeping re-issues it transparently (new pass cookie).
    const passCookie = /^tix_qp_/;
    expect((await page.context().cookies()).some((c) => passCookie.test(c.name))).toBe(true);
    await page.context().clearCookies({ name: passCookie });
    const renewed = await page.request.post('/api/cart/keep', { data: {} });
    expect(renewed.status()).toBe(200);
    expect((await page.context().cookies()).some((c) => passCookie.test(c.name))).toBe(true);

    // Cross-site requests are refused (CSRF origin check like the other cart routes).
    const foreign = await page.request.post('/api/cart/keep', {
      headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      data: {},
    });
    expect(foreign.status()).toBe(403);

    // In the checkout (grace extension armed) the button is gone and the server refuses.
    await page.goto('/checkout');
    await expect(page.locator('#co-first')).toBeVisible();
    await expect
      .poll(async () => (await (await page.request.get('/api/cart')).json()).graceActive)
      .toBe(true);
    const refused = await page.request.post('/api/cart/keep', { data: {} });
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error.code).toBe('CART_IN_CHECKOUT');
    await page.request.delete('/api/cart');
  });
});
