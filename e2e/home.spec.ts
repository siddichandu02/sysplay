/**
 * End-to-end checks for the home page: the tagline, a clean console with no
 * requests to other hosts, and the live hero simulation (servers taken down
 * and brought back by mouse and keyboard, time controls).
 */
import { expect, test } from '@playwright/test';

test('home page loads with the tagline', async ({ page }) => {
  await page.goto('./');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Learn system design by playing with it.' }),
  ).toBeVisible();
});

test('home page loads without console errors or outside requests', async ({ page, baseURL }) => {
  const errors: string[] = [];
  const outsideRequests: string[] = [];
  const origin = new URL(baseURL ?? '').origin;

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(origin) && !url.startsWith('data:')) outsideRequests.push(url);
  });

  await page.goto('./');
  await page.waitForLoadState('networkidle');

  expect(errors).toEqual([]);
  expect(outsideRequests).toEqual([]);
});

test('a server in the hero can be taken down and brought back', async ({ page }) => {
  await page.goto('./');
  const hero = page.getByRole('region', { name: 'Live system' });

  await hero.getByRole('button', { name: 'Take server 2 down' }).click();
  await expect(hero.getByText('spread across 2 of 3 servers')).toBeAttached();
  await expect(hero.getByRole('button', { name: 'Bring server 2 back' })).toBeVisible();

  await hero.getByRole('button', { name: 'Restore all' }).click();
  await expect(hero.getByText('spread across 3 of 3 servers')).toBeAttached();
});

test('the hero keeps serving requests while it is on screen', async ({ page }) => {
  await page.goto('./');
  const served = page.getByRole('region', { name: 'Live system' }).locator('dd').first();
  await expect(served).not.toHaveText('0', { timeout: 5000 });
});

test('hero servers can be toggled from the keyboard', async ({ page }) => {
  await page.goto('./');
  const server = page.getByRole('button', { name: 'Take server 1 down' });
  await server.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Bring server 1 back' })).toBeFocused();
});

test('the hero can be paused, stepped and sped up', async ({ page }) => {
  await page.goto('./');
  const hero = page.getByRole('region', { name: 'Live system' });
  const served = hero.locator('dd').first();
  await expect(served).not.toHaveText('0', { timeout: 5000 });

  await hero.getByRole('button', { name: 'Pause simulation' }).click();
  await expect(hero.getByText(/^Paused\./)).toBeAttached();
  // The counters refresh a few times a second; let the last update land.
  await page.waitForTimeout(500);
  const frozen = await served.textContent();
  await page.waitForTimeout(1200);
  await expect(served).toHaveText(frozen ?? '');

  await hero.getByRole('button', { name: 'Step forward one tick' }).click();
  await hero.getByRole('button', { name: 'Speed: normal speed, 1×. Change speed' }).click();
  await expect(
    hero.getByRole('button', { name: 'Speed: 2 times speed, 2×. Change speed' }),
  ).toBeVisible();
  await hero.getByRole('button', { name: 'Play simulation' }).click();
  await expect(hero.getByRole('button', { name: 'Pause simulation' })).toBeVisible();
});
