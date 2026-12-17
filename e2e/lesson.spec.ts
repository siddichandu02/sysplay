import { expect, test } from '@playwright/test';

test('lessons list opens a lesson with all four parts', async ({ page }) => {
  await page.goto('./#/learn');
  await expect(page).toHaveTitle('Lessons | SysPlay');
  await expect(page.getByText('Not started').first()).toBeVisible();
  await page.getByRole('link', { name: /Your first system/ }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Your first system' })).toBeFocused();
  await expect(page).toHaveTitle('Your first system | SysPlay');
  for (const part of ['Story', 'Sandbox', 'Challenges', 'Recap and quiz']) {
    await expect(page.getByRole('heading', { level: 2, name: part })).toBeAttached();
  }
});

test('story steps forward and remembers how far it got', async ({ page }) => {
  await page.goto('./#/learn/first-system');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Step 2 of 4')).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();

  await page.reload();
  await expect(page.getByText('Step 3 of 4')).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByText('Step 2 of 4')).toBeVisible();
});

test('sandbox takes keyboard shortcuts from the page', async ({ page }) => {
  await page.goto('./#/learn/first-system');
  const sandbox = page.getByRole('region', { name: 'First system sandbox' });
  await sandbox.scrollIntoViewIfNeeded();
  await expect(sandbox.getByRole('button', { name: 'Pause simulation' })).toBeVisible();

  // Nothing focused: Space still pauses the lesson's sandbox.
  await page.evaluate('document.activeElement?.blur()');
  await page.keyboard.press('Space');
  await expect(sandbox.getByRole('button', { name: 'Play simulation' })).toBeVisible();
  await page.keyboard.press(']');
  await expect(sandbox.getByRole('button', { name: /^Speed: 2 times speed/ })).toBeVisible();
  await page.keyboard.press('r');
  await expect(sandbox.getByRole('button', { name: /^Speed: normal speed/ })).toBeVisible();
});

test('a challenge runs over the sandbox and is saved when met', async ({ page }) => {
  await page.goto('./#/learn/first-system');
  await page.getByRole('button', { name: 'Start: Find the breaking point' }).click();
  const sandbox = page.getByRole('region', { name: 'First system sandbox' });
  await expect(sandbox.getByText('Find the breaking point')).toBeVisible();

  // Flood three servers; drops follow within a few seconds.
  const traffic = sandbox.getByRole('slider', { name: 'Traffic' });
  await traffic.focus();
  await page.keyboard.press('End');
  // The sim only runs at frame rate, so on a busy machine the first drop can take a while.
  await expect(sandbox.getByText(/^Found it/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText(
    'Challenge complete',
  );
  await sandbox.getByRole('button', { name: 'Close challenge' }).click();
  await expect(
    page.getByRole('button', { name: 'Play again: Find the breaking point' }),
  ).toBeVisible();

  await page.goto('./#/learn');
  await expect(page.getByText('In progress')).toHaveCount(1);
});

test('quiz gives feedback and a score', async ({ page }) => {
  await page.goto('./#/learn/first-system');
  const answers = [
    'About 9 requests/s',
    'Drops start later, and requests wait longer',
    'Keeps sending it a third of the traffic',
  ];
  for (const [index, answer] of answers.entries()) {
    await page.getByRole('button', { name: answer, exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: index < 2 ? 'Right.' : 'Not quite.' }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: index < 2 ? 'Next question' : 'See your score' })
      .click();
  }
  await expect(page.getByText('Your score')).toBeVisible();
  await expect(page.getByText('/ 3')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Question 1 of 3')).toBeVisible();
});

test('unknown lesson shows a way back', async ({ page }) => {
  await page.goto('./#/learn/nope');
  await expect(page.getByRole('heading', { level: 1, name: 'No lesson here' })).toBeVisible();
  await page.getByRole('link', { name: 'See all lessons' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
});

test('load balancing sandbox switches strategy and slows a server', async ({ page }) => {
  await page.goto('./#/learn/load-balancing');
  const sandbox = page.getByRole('region', { name: 'Load balancer sandbox' });
  await sandbox.scrollIntoViewIfNeeded();

  const strategy = sandbox.getByRole('radiogroup', { name: 'Strategy' });
  await strategy.getByRole('radio', { name: 'Round robin', exact: true }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(strategy.getByRole('radio', { name: 'Least connections' })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  const slow = sandbox.getByRole('button', { name: 'Slow server 2 down' });
  await slow.click();
  await expect(slow).toHaveAttribute('aria-pressed', 'true');
  await sandbox.getByRole('button', { name: 'Take big server down', exact: true }).first().click();
  await expect(sandbox.getByText(/Least connections is spreading/)).toBeAttached({ timeout: 5000 });
});
