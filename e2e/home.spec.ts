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
