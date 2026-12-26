/**
 * End-to-end checks for offline use. The service worker is blocked in every
 * other file; here it runs, and the site has to open with the network off.
 * Also checks that a page whose chunk failed to load says so.
 */
import { expect, test } from '@playwright/test';

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });

  test('after one visit the site opens and runs without a network', async ({ page, context }) => {
    await page.goto('./');
    await expect(page.getByText('SysPlay works offline now')).toBeVisible({ timeout: 20_000 });

    await context.setOffline(true);
    await page.goto('./#/learn/caching');
    // A real reload: the page itself has to come from the saved copy.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Caching' })).toBeVisible();
    // The lesson's own chunk and its live scene come from the saved copy too.
    await expect(page.locator('canvas').first()).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Lessons' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  });

  test('the offline note shows only once', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByText('SysPlay works offline now')).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn system design');
    await page.waitForTimeout(1500);
    await expect(page.getByText('SysPlay works offline now')).toHaveCount(0);
  });
});

test('a page whose chunk is gone explains itself instead of going blank', async ({ page }) => {
  await page.route('**/assets/KitPage-*.js', (route) => route.abort());
  await page.goto('./#/kit');
  await expect(
    page.getByRole('heading', { level: 1, name: 'This page didn’t load' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' }).first()).toBeVisible();
  await expect(page.getByText('A new version of SysPlay is out')).toBeVisible();
});
