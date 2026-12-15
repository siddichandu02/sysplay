import { expect, test } from '@playwright/test';

test('theme toggle switches to light and is remembered', async ({ page }) => {
  await page.goto('./#/kit');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');

  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toBeVisible();
});

test('sandbox controls respond to mouse and keyboard', async ({ page }) => {
  await page.goto('./#/kit');

  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByText('Simulation running', { exact: false })).toBeVisible();

  const traffic = page.getByRole('slider', { name: 'Traffic' });
  await traffic.focus();
  await page.keyboard.press('ArrowRight');
  await expect(traffic).toHaveAttribute('aria-valuetext', '250 rps');

  const paths = page.getByRole('switch', { name: 'Show request paths' });
  await paths.focus();
  await page.keyboard.press('Space');
  await expect(paths).toHaveAttribute('aria-checked', 'false');
});

test('actions report back with a toast', async ({ page }) => {
  await page.goto('./#/kit');
  const notifications = page.getByRole('region', { name: 'Notifications' });
  await page.getByRole('button', { name: 'Kill a server' }).click();
  await expect(notifications.getByRole('status')).toContainText('Server 2 is down');

  await page.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(notifications.getByRole('status')).toHaveCount(0);
});
