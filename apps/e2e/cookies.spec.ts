import { expect, test } from '@playwright/test';

test('cookie notice shows on the first visit, can be dismissed and stays dismissed', async ({
  page,
}) => {
  await page.goto('/');
  const notice = page.getByTestId('cookie-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('technically necessary cookies');

  await notice.getByRole('button', { name: 'OK' }).click();
  await expect(notice).toBeHidden();

  await page.reload();
  await expect(page.locator('a[href*="/events/"]').first()).toBeVisible();
  await expect(page.getByTestId('cookie-notice')).toHaveCount(0);
});

test('the notice links to the cookie page, which lists the cart cookie', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('cookie-notice').getByRole('link', { name: 'Learn more' }).click();
  await expect(page).toHaveURL(/\/cookies$/);
  await expect(page.getByRole('heading', { name: 'Cookies', level: 1 })).toBeVisible();
  const shopCookies = page.getByTestId('cookies-shop');
  await expect(shopCookies.getByRole('cell', { name: 'tix_sid', exact: true })).toBeVisible();
  await expect(shopCookies.getByRole('cell', { name: 'tix_cookie_notice' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'IP addresses' })).toBeVisible();
});

test('the footer links to the cookie page in German as well', async ({ page }) => {
  await page.goto('/de');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Cookies' }).click();
  await expect(page).toHaveURL(/\/de\/cookies$/);
  await expect(page.getByRole('heading', { name: 'Cookies im Shop' })).toBeVisible();
});

test('over plain http the cookies carry no Secure flag (they would be dropped otherwise)', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByTestId('cookie-notice').getByRole('button', { name: 'OK' }).click();
  const cookies = await context.cookies();
  const sid = cookies.find((c) => c.name === 'tix_sid');
  expect(sid, 'session cookie').toBeTruthy();
  expect(sid!.httpOnly).toBe(true);
  for (const c of cookies) expect(c.secure, `${c.name} is not Secure over http`).toBe(false);
});

test('the cookie page lists the sign-out flag cookie', async ({ page }) => {
  await page.goto('/cookies');
  await expect(
    page.getByTestId('cookies-shop').getByRole('cell', { name: 'tix_csd', exact: true }),
  ).toBeVisible();
});
