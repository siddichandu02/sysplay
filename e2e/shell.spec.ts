import { expect, test } from '@playwright/test';

test('header nav moves between pages and marks the current one', async ({ page }) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');

  await nav.getByRole('link', { name: 'Design kit' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Design kit' })).toBeFocused();
  await expect(page).toHaveTitle('Design kit | SysPlay');
  await expect(nav.getByRole('link', { name: 'Design kit' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await page.getByRole('link', { name: 'SysPlay home' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn system design');
});

test('every page has the footer', async ({ page }) => {
  for (const path of ['./', './#/kit']) {
    await page.goto(path);
    await expect(page.getByRole('contentinfo')).toContainText('Runs entirely in your browser');
  }
});
