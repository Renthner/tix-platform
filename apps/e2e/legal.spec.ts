import { expect, test } from '@playwright/test';

// Runs in the admin project (signed-in super admin). Restores "no legal pages" at the end.

async function saveLegal(page: import('@playwright/test').Page) {
  // Success is announced with a toast.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Changes saved.').first()).toBeVisible();
}

test.describe.serial('legal pages', () => {
  test('built-in imprint + privacy: template, footer links, public pages, German fallback', async ({
    page,
  }) => {
    await page.goto('/admin/settings/legal');
    const imprint = page.getByTestId('legal-page-imprint');
    await imprint.getByLabel('Built-in page').check();
    await imprint.getByTestId('legal-template-imprint').click();
    await expect(imprint).toContainText('not legal advice');
    const privacy = page.getByTestId('legal-page-privacy');
    await privacy.getByLabel('Built-in page').check();
    await privacy.getByTestId('legal-template-privacy').click();
    // Terms stay an external link.
    const terms = page.getByTestId('legal-page-terms');
    await terms.getByLabel('Link to an external page').check();
    await terms.getByLabel('Address of the page').fill('https://terms.example.org/agb');
    await saveLegal(page);

    // Footer: internal links for the built-in pages, the external one for the terms.
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByRole('link', { name: 'Imprint' })).toHaveAttribute(
      'href',
      /\/imprint$/,
    );
    await expect(footer.getByRole('link', { name: 'Privacy' })).toHaveAttribute(
      'href',
      /\/privacy$/,
    );
    await expect(footer.getByRole('link', { name: 'Terms' })).toHaveAttribute(
      'href',
      'https://terms.example.org/agb',
    );

    await footer.getByRole('link', { name: 'Imprint' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Imprint');
    await expect(page.getByTestId('legal-page-imprint')).toContainText(
      'Information about the provider',
    );
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy policy');
    await expect(page.getByTestId('legal-page-privacy')).toContainText('Controller');
    // No translation of the page yet: German visitors get the default-language text.
    await page.goto('/de/privacy');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Datenschutzerklärung');
    await expect(page.getByTestId('legal-page-privacy')).toContainText('Controller');
    // Included in the sitemap while indexing is on (404 otherwise).
    const sitemap = await page.request.get('/sitemap.xml');
    if (sitemap.ok()) expect(await sitemap.text()).toContain('/privacy');
  });

  test('switching back to external links removes the built-in pages', async ({ page }) => {
    await page.goto('/admin/settings/legal');
    for (const kind of ['imprint', 'privacy', 'terms']) {
      const box = page.getByTestId(`legal-page-${kind}`);
      await box.getByLabel('Link to an external page').check();
      await box.getByLabel('Address of the page').fill('');
    }
    await saveLegal(page);
    expect((await page.goto('/imprint'))?.status()).toBe(404);
    await page.goto('/');
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Imprint' })).toHaveCount(
      0,
    );
  });
});
