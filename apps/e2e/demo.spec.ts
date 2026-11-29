import { expect, test } from '@playwright/test';

/**
 * Public demo kit (docs/operations/DEMO.md) against the stack of scripts/e2e/run-demo.mjs: the
 * seeded "Lindenhafen Live" demo, the demo banner, the published demo login, server-side blocks for
 * the demo admin and the mail catcher. Runs only as project `demo` (E2E_DEMO=1).
 */
const EMAIL = process.env.E2E_DEMO_ADMIN_EMAIL ?? 'manager@demo.example.org';
const PASSWORD = process.env.E2E_DEMO_ADMIN_PASSWORD ?? '';
const MAILPIT = process.env.E2E_DEMO_MAILPIT_URL ?? 'http://127.0.0.1:18132';
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test.describe.configure({ mode: 'serial' });

test('the shop shows the seeded demo and the demo banner', async ({ page, browser }) => {
  // German shop, German banner (own context: the language choice sticks to the browser).
  const german = await browser.newContext();
  try {
    const de = await german.newPage();
    await de.goto('/de');
    await expect(de.getByTestId('demo-banner')).toContainText('Demo-Shop');
  } finally {
    await german.close();
  }

  await page.goto('/');
  const banner = page.getByTestId('demo-banner');
  await expect(banner).toContainText('Demo shop');
  await expect(banner).toContainText('04:00 and 16:00 (Europe/Berlin)');
  await expect(banner.getByRole('link', { name: 'Try the admin' })).toHaveAttribute(
    'href',
    /\/admin\/login$/,
  );
  for (const title of [
    'Starcatchers – A Night in Orbit',
    'Jazz on the Quay',
    'Neon Harbour Night',
    'Captain Gull and the Lighthouse Treasure',
  ]) {
    await expect(page.getByRole('heading', { name: title }).first()).toBeVisible();
  }

  // The seated show has its plan; the lobby show its pre-registration lobby.
  await page.goto('/events/jazz-on-the-quay');
  await expect(page.locator('svg g[data-seat]').first()).toBeAttached({ timeout: 30_000 });
  await page.goto('/events/starcatchers-summer');
  await expect(page.getByText('Summer premiere presale')).toBeVisible({ timeout: 30_000 });
});

test('a guest order by bank transfer reaches the mail catcher (PayPal is off)', async ({
  page,
}) => {
  const email = `visitor-${Date.now()}@visitor-demo.de`;
  await page.goto('/events/neon-harbour-night');
  await expect(page.getByTestId('admission-ticket-list')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'One ticket more: Floor' }).click();
  await page
    .getByRole('button', { name: /Continue to cart/i })
    .first()
    .click();
  await page.waitForURL(/\/cart/);
  await page.getByRole('link', { name: /Proceed to checkout/i }).click();
  await page.waitForURL(/\/checkout/);
  await expect(page.getByRole('radio', { name: /PayPal/i })).toBeDisabled();
  await expect(page.getByText('Public demo: use a made-up e-mail address')).toBeVisible();
  await page.locator('#co-first').fill('Robin');
  await page.locator('#co-last').fill('Visitor');
  await page.locator('#co-email').fill(email);
  await page.getByRole('radio', { name: /Bank transfer/i }).check({ force: true });
  await page.locator('button[role=checkbox]').last().click({ force: true });
  await page.getByRole('button', { name: /Place binding order/i }).click();
  await page.waitForURL(/\/orders\//, { timeout: 30_000 });

  await expect(async () => {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const body = (await res.json()) as { messages_count?: number; total?: number };
    expect(body.messages_count ?? body.total ?? 0).toBeGreaterThan(0);
  }).toPass({ timeout: 30_000 });
});

test('the demo admin signs in with the published login; blocked actions are refused', async ({
  page,
}) => {
  await page.goto('/admin/login');
  const credentials = page.getByTestId('demo-credentials');
  await expect(credentials).toContainText(EMAIL);
  await expect(credentials).toContainText(PASSWORD);
  // Pre-filled: one click signs in.
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 30_000 });
  await expect(page.getByTestId('demo-banner')).toContainText('Public demo');

  // Statistics and orders are open to the demo admin.
  await page.goto('/admin/statistics');
  await expect(page).toHaveURL(/\/admin\/statistics/);
  await page.goto('/admin/orders');
  await expect(page.locator('a[href^="/admin/orders/"]').first()).toBeVisible();

  // Settings pages of super admins stay closed (role gate).
  await page.goto('/admin/settings/email');
  await expect(page).toHaveURL(/\/admin\?denied=1/);

  // Uploads are refused server-side with DEMO_MODE.
  const upload = await page.request.post('/api/admin/media', {
    headers: { origin: new URL(page.url()).origin },
    multipart: {
      kind: 'EVENT_IMAGE',
      file: { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') },
    },
  });
  expect(upload.status()).toBe(403);
  expect((await upload.json()).error.code).toBe('DEMO_MODE');

  // The shared demo password cannot be changed.
  await page.goto('/admin/account');
  await page.locator('#currentPassword').fill(PASSWORD);
  await page.locator('#newPassword').fill('Another-Password-123');
  await page.locator('#confirmPassword').fill('Another-Password-123');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Not available in the public demo')).toBeVisible();
});
