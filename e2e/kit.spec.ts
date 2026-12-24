/**
 * End-to-end checks on the design kit page (#/kit): the theme toggle and its
 * memory, base controls by mouse and keyboard, toasts, and the live readouts
 * following the time controls.
 */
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

  const time = page.getByRole('toolbar', { name: 'Kit sandbox time' });
  await time.getByRole('button', { name: 'Play simulation' }).click();
  await expect(page.getByText('Simulation running', { exact: false })).toBeVisible();

  const traffic = page.getByRole('slider', { name: 'Traffic', exact: true });
  await traffic.focus();
  await page.keyboard.press('ArrowRight');
  await expect(traffic).toHaveAttribute('aria-valuetext', '250 rps');

  const paths = page.getByRole('switch', { name: 'Show request paths' });
  await paths.focus();
  await page.keyboard.press('Space');
  await expect(paths).toHaveAttribute('aria-checked', 'false');

  // Shortcuts work while focus is inside the card: R resets, Space pauses.
  await traffic.focus();
  await page.keyboard.press('r');
  await expect(traffic).toHaveAttribute('aria-valuetext', '240 rps');
  await expect(page.getByText('Simulation paused', { exact: false })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByText('Simulation running', { exact: false })).toBeVisible();
});

test('actions report back with a toast', async ({ page }) => {
  await page.goto('./#/kit');
  const notifications = page.getByRole('region', { name: 'Notifications' });
  await page.getByRole('button', { name: 'Kill a server' }).click();
  await expect(notifications.getByRole('status')).toContainText('Server 2 is down');

  await page.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(notifications.getByRole('status')).toHaveCount(0);
});

test('live readouts draw and follow the time controls', async ({ page }) => {
  await page.goto('./#/kit');
  const readouts = page.getByRole('toolbar', { name: 'Readout time' });
  await readouts.scrollIntoViewIfNeeded();

  const canvas = page.getByTestId('readouts-canvas');
  await expect(canvas).toBeVisible();
  // The canvas is drawn at device pixel ratio, so its backing store is never smaller than its box.
  const backing = Number(await canvas.getAttribute('width'));
  const box = (await canvas.boundingBox())?.width ?? 0;
  expect(backing).toBeGreaterThanOrEqual(Math.floor(box));

  await readouts.getByRole('button', { name: 'Pause simulation' }).click();
  await expect(readouts.getByRole('button', { name: 'Play simulation' })).toBeVisible();

  const traffic = page.getByRole('slider', { name: 'Incoming traffic' });
  await traffic.focus();
  await page.keyboard.press('ArrowRight');
  await expect(traffic).toHaveAttribute('aria-valuetext', '9 requests/s');
});
