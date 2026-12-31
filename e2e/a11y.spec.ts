/**
 * Accessibility sweep: every page, in dark and light, checked with axe
 * against WCAG 2.1 A/AA plus axe's best practices. Runs in both projects, so
 * phone layouts (where some labels change) are checked too.
 *
 * Reduced motion keeps entrances short, but cards still fade in for a moment
 * and axe would measure half-faded text. So each check retries until the page
 * has settled: a real problem stays, a fading one goes away.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** Same key the theme toggle saves to. */
const THEME_KEY = 'sysplay.theme';
const THEMES = ['dark', 'light'] as const;
const RULE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];
/** How long a page may take to settle before its violations count. */
const SETTLE_MS = 10_000;

const LESSONS = [
  'first-system',
  'load-balancing',
  'caching',
  'rate-limiting',
  'queues',
  'database-indexes',
  'lsm-trees',
  'replication',
  'sharding',
  'kafka-basics',
  'kafka-delivery',
  'raft-election',
  'raft-log',
  'cap-partitions',
  'distributed-transactions',
  'cdn-dns',
];
const PAGES = [
  '',
  'learn',
  'learn/path',
  'learn/progress',
  'build',
  'build/blog',
  'kit',
  'nowhere',
  'build/nope',
  ...LESSONS.map((id) => `learn/${id}`),
];

test.use({ reducedMotion: 'reduce' });

/** Violations as short lines, so a failure says what and where at a glance. */
async function violations(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).withTags(RULE_TAGS).analyze();
  return result.violations.flatMap((violation) =>
    violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')}`),
  );
}

for (const path of PAGES) {
  test(`no accessibility violations on /${path}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto(`./#/${path}`);
    for (const theme of THEMES) {
      // A hash-only goto would not reload the page, so switch themes by reloading.
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [THEME_KEY, theme]);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(async () => expect(await violations(page)).toEqual([])).toPass({
        timeout: SETTLE_MS,
      });
    }
  });
}

// Motion can add attributes of its own (a tap gesture makes an element
// focusable), so a few pages full of controls are checked with it on too.
test.describe('with full motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  for (const path of ['kit', 'build', 'learn/queues']) {
    test(`no accessibility violations on /${path}`, async ({ page }) => {
      await page.goto(`./#/${path}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(async () => expect(await violations(page)).toEqual([])).toPass({
        timeout: SETTLE_MS,
      });
    });
  }
});

test('skip link is the first tab stop and jumps to the page heading', async ({ page }) => {
  await page.goto('./#/learn');
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('button', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeFocused();
});

test('search and shortcut sheets pass the same checks while open', async ({ page }) => {
  await page.goto('./#/learn/caching');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('raft');
  await expect(page.getByRole('option').first()).toBeVisible();
  await expect(async () => expect(await violations(page)).toEqual([])).toPass({
    timeout: SETTLE_MS,
  });
  await page.keyboard.press('Escape');
  // Let the palette finish leaving, so only the shortcuts sheet is checked.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(async () => expect(await violations(page)).toEqual([])).toPass({
    timeout: SETTLE_MS,
  });
});

test('the sandbox shortcuts card leads on to every shortcut', async ({ page }) => {
  await page.goto('./#/learn/first-system');
  const sandbox = page.getByRole('region', { name: 'First system sandbox' });
  const hint = sandbox.getByRole('button', { name: 'Keyboard shortcuts' });
  await hint.click();
  await sandbox.getByRole('button', { name: 'All shortcuts' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(hint).toBeFocused();
});

test('a running challenge and an answered quiz pass too', async ({ page }) => {
  await page.goto('./#/learn/first-system');
  await page.getByRole('button', { name: 'Start: Find the breaking point' }).click();
  await expect(page.getByRole('group', { name: 'Running challenge' })).toBeVisible();
  await expect(async () => expect(await violations(page)).toEqual([])).toPass({
    timeout: SETTLE_MS,
  });

  const quiz = page.getByRole('region', { name: 'Recap and quiz' });
  await quiz.getByRole('button').nth(1).click();
  await expect(page.getByText(/Question 1 of/)).toBeVisible();
  await expect(async () => expect(await violations(page)).toEqual([])).toPass({
    timeout: SETTLE_MS,
  });
});
