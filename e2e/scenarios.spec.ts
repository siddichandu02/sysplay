/**
 * Scenarios on the design board, from the list to a launch that holds or
 * fails, and what they leave behind on the progress map.
 */
import { expect, test, type Page } from '@playwright/test';

/** Starts with something saved in the browser, unless a later page already changed it. */
async function withSaved(page: Page, key: string, value: unknown): Promise<void> {
  await page.addInitScript(
    ([name, text]) => {
      if (name && text && !localStorage.getItem(name)) localStorage.setItem(name, text);
    },
    [key, JSON.stringify(value)],
  );
}

/** Two servers behind a load balancer: what the blog needs. */
const BLOG_DESIGN = {
  parts: [
    { id: 'client-1', kind: 'client', cell: { col: 0, row: 2 } },
    { id: 'balancer-1', kind: 'balancer', cell: { col: 2, row: 2 } },
    { id: 'server-1', kind: 'server', cell: { col: 4, row: 1 } },
    { id: 'server-2', kind: 'server', cell: { col: 4, row: 3 } },
    { id: 'database-1', kind: 'database', cell: { col: 6, row: 2 } },
  ],
  links: [
    { from: 'client-1', to: 'balancer-1' },
    { from: 'balancer-1', to: 'server-1' },
    { from: 'balancer-1', to: 'server-2' },
    { from: 'server-1', to: 'database-1' },
    { from: 'server-2', to: 'database-1' },
  ],
};

const news = (page: Page) => page.getByRole('status', { name: 'Launch news' });

/** Turns the clock up to 4x and launches. */
async function launch(page: Page): Promise<void> {
  // A launch takes 15 simulated seconds, and a busy machine draws slowly.
  test.setTimeout(90_000);
  const button = page.getByRole('button', { name: 'Launch', exact: true });
  await expect(button).toBeVisible();
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await button.click();
}

test('a design that copes gets through the launch, and it is remembered', async ({ page }) => {
  await withSaved(page, 'sysplay.design.blog', BLOG_DESIGN);
  await page.goto('./#/build');
  await page.getByRole('link', { name: /A blog that stays up/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('A blog that stays up');
  await expect(page).toHaveTitle('A blog that stays up | SysPlay');

  await launch(page);
  await expect(news(page)).toContainText('It held.', { timeout: 60_000 });
  await expect(page.getByText('Achievement: It held')).toBeVisible();

  await page.goto('./#/learn/progress');
  await expect(page.getByRole('link', { name: /^A blog that stays up \. It held$/ })).toBeVisible();
  await expect(page.getByText('1 of 12 earned.')).toBeVisible();
});

test('a single server fails the launch, and the page says why', async ({ page }) => {
  await page.goto('./#/build/blog');
  await launch(page);
  await expect(news(page)).toContainText('It gave way at “A server breaks”.', { timeout: 60_000 });
  await expect(news(page)).toContainText('Server is broken');
  await expect(page.getByText('Missed at the launch')).toBeVisible();
  // Once it is over there is a hint and another try.
  await expect(page.getByRole('button', { name: 'Launch again' })).toBeVisible({ timeout: 30_000 });
  await expect(news(page).getByRole('link', { name: /Load balancing/ })).toBeVisible();
});

test('a design over the budget can’t be launched', async ({ page }) => {
  await page.goto('./#/build/blog');
  await page.getByRole('button', { name: 'Add a database' }).press('Enter');
  await expect(news(page)).toHaveText('That is $60 a month over the budget.');
  await expect(page.getByRole('button', { name: 'Launch', exact: true })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('working on a scenario leaves the free design alone', async ({ page }) => {
  await page.goto('./#/build/live-scores');
  const board = page.getByRole('group', { name: 'Design board' });
  await expect(board.locator('[data-part]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Add a cache' }).press('Enter');
  await expect(board.locator('[data-part]')).toHaveCount(2);

  await page.getByRole('main').getByRole('link', { name: 'Design a system' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Design a system');
  await expect(board.locator('[data-part]')).toHaveCount(5);
});

test('an unknown scenario says so and leads to the board', async ({ page }) => {
  await page.goto('./#/build/nope');
  await expect(page.getByRole('heading', { level: 1, name: 'No scenario here' })).toBeVisible();
  await expect(page).toHaveTitle('Scenario not found | SysPlay');
  await expect(page.getByRole('group', { name: 'Design board' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Go to the design board' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Design a system');
});

test('the progress map leads to the next unfinished lesson', async ({ page }) => {
  await withSaved(page, 'sysplay.progress', {
    'first-system': { storyStep: 3, challenges: ['a', 'b'], quizBest: 3 },
  });
  await page.goto('./#/learn');
  await page.getByRole('link', { name: 'Your progress' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.getByText('1 of 16 lessons, 2 of 47 challenges')).toBeVisible();
  await expect(
    page.getByRole('link', { name: /^Load balancing \. Next up \. Not started$/ }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Continue with Load balancing' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Load balancing');
});
