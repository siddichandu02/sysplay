/**
 * End-to-end checks for the frame around every page: header navigation,
 * footer, the not-found page, search, the Ctrl+K and ? sheets, the learning path start, and
 * two tabs open at once.
 */
import { expect, test } from '@playwright/test';

test('header nav moves between pages and marks the current one', async ({ page }) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');

  await nav.getByRole('link', { name: 'Lessons' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeFocused();
  await expect(page).toHaveTitle('Lessons | SysPlay');
  await expect(nav.getByRole('link', { name: 'Lessons' })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('link', { name: 'SysPlay home' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn system design');
});

test('every page has the footer', async ({ page }) => {
  for (const path of ['./', './#/kit']) {
    await page.goto(path);
    await expect(page.getByRole('contentinfo')).toContainText('Runs entirely in your browser');
  }
});

test('an unknown address says so and leads home', async ({ page }) => {
  await page.goto('./#/nowhere');
  await expect(page.getByRole('heading', { level: 1, name: 'Nothing here' })).toBeVisible();
  await expect(page).toHaveTitle('Page not found | SysPlay');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);
  await page.getByRole('link', { name: 'Go to the home page' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn system design');
  await expect(page).toHaveTitle('SysPlay: learn system design by playing with it');
});

test('search finds a lesson and opens it', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Search' }).click();
  const field = page.getByRole('combobox');
  await expect(field).toBeFocused();
  await field.fill('consistent hash');
  await expect(page.getByRole('option').first()).toContainText('Sharding and consistent hashing');
  await field.press('Enter');
  await expect(page).toHaveURL(/#\/learn\/sharding$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('ctrl+k and ? open the sheets, escape closes them', async ({ page }) => {
  await page.goto('./#/learn');
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: 'Search SysPlay' })).toBeVisible();
  await page.keyboard.type('url');
  await expect(page.getByRole('option').first()).toContainText('A URL shortener');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.keyboard.press('?');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toContainText('Play or pause');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('learning path starts where the learner says', async ({ page }) => {
  await page.goto('./#/learn/path');
  await expect(page).toHaveTitle('Learning path | SysPlay');
  await expect(page.getByRole('link', { name: 'Start Your first system' })).toBeVisible();

  await page.getByRole('radio', { name: 'I know databases too' }).click();
  await expect(page.getByRole('link', { name: 'Start Kafka basics' })).toBeVisible();
  await expect(page.getByText('You can skip this')).toHaveCount(2);

  await page.reload();
  await expect(page.getByRole('radio', { name: 'I know databases too' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByRole('link', { name: 'Start Kafka basics' }).click();
  await expect(page).toHaveURL(/#\/learn\/kafka-basics$/);
});

test('two open tabs keep each other’s progress and theme', async ({ context }) => {
  const first = await context.newPage();
  const second = await context.newPage();
  await first.goto('./#/learn/first-system');
  await second.goto('./#/learn/load-balancing');

  // Progress made in the first tab must survive a save in the second.
  await first.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(first.getByText('Step 2 of 4')).toBeVisible();
  await second.getByRole('button', { name: 'Next', exact: true }).click();
  await first.reload();
  await expect(first.getByText('Step 2 of 4')).toBeVisible();

  await first.goto('./#/kit');
  await first.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(second.locator('html')).toHaveAttribute('data-theme', 'light');
});
