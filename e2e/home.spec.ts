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
