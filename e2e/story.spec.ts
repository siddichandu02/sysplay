/**
 * Story scenes stay readable: every label in every step of every lesson's
 * story draws at least as large on screen as the canvas scenes allow. Story
 * scenes are SVG and scale down with the page, so a label that looks fine on
 * a laptop can shrink below reading size on a 360 px phone; the phone
 * project is the one that catches it.
 */
import { expect, test } from '@playwright/test';

/** Same floor as MIN_TEXT_CSS_PX in src/render/text.ts, which canvas scenes use. */
const MIN_TEXT_CSS_PX = 8;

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

for (const lesson of LESSONS) {
  test(`story labels in ${lesson} are large enough to read`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`./#/learn/${lesson}`);
    const steps = page.getByRole('list', { name: 'Story steps' }).getByRole('button');
    await expect(steps.first()).toBeVisible();
    const scene = page.locator('section svg[role="img"]').first();

    const count = await steps.count();
    for (let step = 0; step < count; step += 1) {
      await steps.nth(step).click();
      // Each label's size on screen: its font size times how far the scene is scaled.
      const tooSmall = await scene.evaluate((svg, floor) => {
        // e2e code has no DOM globals at type level, so reach the window through the element.
        const view = svg.ownerDocument.defaultView;
        if (!view) return ['no window'];
        const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
        return [...svg.querySelectorAll('text')]
          .filter((label) => label.textContent?.trim())
          .map((label) => ({
            text: label.textContent?.trim(),
            px: parseFloat(view.getComputedStyle(label).fontSize) * scale,
          }))
          .filter(({ px }) => px < floor)
          .map(({ text, px }) => `${text} (${px.toFixed(1)} px)`);
      }, MIN_TEXT_CSS_PX);
      expect(tooSmall, `step ${step + 1}`).toEqual([]);
    }
  });
}
