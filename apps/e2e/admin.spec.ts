import { expect, test } from '@playwright/test';
import { collectCsp, EVENT_SLUG } from './helpers';

// Runs with the stored admin session (see auth.setup.ts).

test('dashboard shows the first-steps checklist', async ({ page }) => {
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await expect(page.getByText('First steps').first()).toBeVisible();
  await expect(page.getByText(/\d+ of \d+ steps done/)).toBeVisible();
});

test('orders list shows the shop order with its tickets', async ({ page }) => {
  await page.goto('/admin/orders');
  const row = page.locator('table tbody tr', { hasText: 'eva.e2e@example.org' }).first();
  await expect(row).toBeVisible();
  const headers = await page.locator('table thead th').allInnerTexts();
  const col = headers.findIndex((h) => h.trim() === 'Tickets');
  expect(col).toBeGreaterThanOrEqual(0);
  const tickets = Number((await row.locator('td').nth(col).innerText()).trim());
  expect(tickets).toBeGreaterThan(0);
  await expect(row).toContainText('Awaiting transfer');
});

test('event list shows a cover thumbnail or placeholder per row', async ({ page }) => {
  await page.goto('/admin/events');
  const rows = page.locator('table tbody tr');
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  await expect(page.getByTestId('event-cover-thumb')).toHaveCount(count);
});

test('event row is clickable as a whole, Duplicate does not navigate', async ({ page }) => {
  await page.goto('/admin/events');
  const row = page.getByTestId('event-row').first();
  await expect(row).toBeVisible();
  // Row actions live in the "⋯" menu (retried until hydration has attached the trigger).
  await expect(async () => {
    if (await page.getByRole('dialog').isVisible()) return;
    const item = page.getByRole('menuitem', { name: 'Duplicate' });
    if (!(await item.isVisible())) await row.getByTestId('event-row-actions').click();
    await expect(page.getByRole('menuitem', { name: 'Export' })).toHaveAttribute(
      'href',
      /\/api\/admin\/events\/[0-9a-f-]{36}\/export$/,
      { timeout: 2_000 },
    );
    await item.click({ timeout: 2_000 });
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/admin\/events$/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Click a plain cell (venue column), not the name text. The name link is stretched over the
  // whole row, so Playwright's actionability check would see the cell as covered: click with the
  // mouse at the cell's position, as a user does (the stretched link receives it).
  const box = await row.locator('td').nth(2).boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]{36}/);
});

test('appearance settings show the start page card', async ({ page }) => {
  await page.goto('/admin/settings/startPage');
  await expect(page.getByRole('heading', { level: 1, name: 'Start page' })).toBeVisible();
  await expect(page.locator('#startPage')).toBeVisible();
});

async function eventId(page: import('@playwright/test').Page): Promise<string> {
  await page.goto('/admin/events');
  const link = page.locator('a[href^="/admin/events/"]', { hasText: 'Demo Concert' }).first();
  const href = await link.getAttribute('href');
  const id = /\/admin\/events\/([0-9a-f-]{36})/.exec(href ?? '')?.[1];
  expect(id, `event id of ${EVENT_SLUG}`).toBeTruthy();
  return id!;
}

test('seat plan editor renders its canvas', async ({ page }) => {
  const id = await eventId(page);
  // The editor builds zod schemas in the browser: zod's eval probe must stay off (jitless is set
  // by every schema module of @tix/shared, see zod-config.ts) – no CSP violation.
  const violations = await collectCsp(page);
  await page.goto(`/admin/events/${id}/seating`);
  await page.getByRole('link', { name: 'Open seating editor' }).click();
  await page.waitForURL('**/admin/seat-maps/**');
  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const size = await canvas.evaluate((c) => [
    (c as HTMLCanvasElement).width,
    (c as HTMLCanvasElement).height,
  ]);
  expect(size[0]).toBeGreaterThan(100);
  expect(size[1]).toBeGreaterThan(100);
  expect(await violations()).toEqual([]);
});

test('ticket designer preview iframe receives a blob: src', async ({ page }) => {
  const id = await eventId(page);
  const violations = await collectCsp(page);
  await page.goto(`/admin/events/${id}/ticket`);
  await page.getByRole('link', { name: 'Edit design' }).first().click();
  await page.waitForURL('**/admin/ticket-templates/**');
  await expect(page.locator('iframe[src^="blob:"]')).toHaveCount(1, { timeout: 30_000 });
  expect(await violations()).toEqual([]);
});

test('price category switch "Offer best-available booking" controls the shop dropdown', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const id = await eventId(page);
  const row = () => page.getByRole('row').filter({ hasText: 'Category 3' });
  const setOffered = async (offered: boolean) => {
    await page.goto(`/admin/events/${id}/pricing`);
    await row().getByRole('button').first().click();
    const dialog = page.getByRole('dialog');
    const toggle = dialog.getByRole('switch', { name: 'Offer best-available booking' });
    await expect(toggle).toBeVisible();
    await expect(dialog.getByText(/wheelchair places/)).toBeVisible();
    if ((await toggle.getAttribute('aria-checked')) === String(!offered)) await toggle.click();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  const dropdownOptions = async (): Promise<string[]> => {
    const shop = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    try {
      const p = await shop.newPage();
      const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:18090';
      await p.goto(`${baseURL}/events/${EVENT_SLUG}`);
      await expect(p.locator('g[data-seat]').first()).toBeAttached({ timeout: 30_000 });
      const box = p.locator('aside').filter({ hasText: 'Best available' });
      await box.getByRole('combobox').click();
      return await p.getByRole('option').allTextContents();
    } finally {
      await shop.close();
    }
  };
  try {
    // Default ON: all seated categories are offered.
    expect((await dropdownOptions()).some((o) => o.startsWith('Category 3'))).toBe(true);
    await setOffered(false);
    await expect
      .poll(async () => (await dropdownOptions()).map((o) => o.split(' · ')[0]), {
        timeout: 30_000,
      })
      .not.toContain('Category 3');
    expect((await dropdownOptions()).map((o) => o.split(' · ')[0])).toContain('Category 1');
  } finally {
    await setOffered(true);
  }
  await expect
    .poll(async () => (await dropdownOptions()).map((o) => o.split(' · ')[0]), { timeout: 30_000 })
    .toContain('Category 3');
});
