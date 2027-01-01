/**
 * End-to-end checks for lessons: the shared page (story, sandbox, challenge,
 * quiz), each sandbox's break-it controls, the challenges a learner can win
 * by playing, and keyboard focus for every sandbox in SANDBOXES. A new lesson
 * adds its sandbox there.
 */
import { expect, test, type Locator } from '@playwright/test';

/** Challenge tests wait on a sim that slows down with the machine, so they get longer. */
const CHALLENGE_TEST_TIMEOUT_MS = 90_000;

/**
 * Runs a sandbox at 4x. Challenge tests wait on sim time, and the sim only
 * advances at frame rate, so under parallel load real time alone is slow.
 */
async function fastForward(sandbox: Locator) {
  test.setTimeout(CHALLENGE_TEST_TIMEOUT_MS);
  const speed = sandbox.getByRole('button', { name: /^Speed: / });
  await speed.click();
  await speed.click();
  await expect(sandbox.getByRole('button', { name: /^Speed: 4 times speed/ })).toBeVisible();
}

/** The running challenge's card. Its note is also read out, so the text alone matches twice. */
const hud = (sandbox: Locator) => sandbox.getByRole('group', { name: 'Running challenge' });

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

test('sandbox keys stay with an open sheet', async ({ page }) => {
  await page.goto('./#/learn/first-system');
  const sandbox = page.getByRole('region', { name: 'First system sandbox' });
  await expect(sandbox.getByRole('button', { name: 'Pause simulation' })).toBeVisible();

  await page.evaluate('document.activeElement?.blur()');
  await page.keyboard.press('?');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  // A click on the sheet's heading puts focus on the sheet itself.
  await sheet.getByRole('heading').first().click();
  await page.keyboard.press('Space');
  await page.keyboard.press(']');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(sandbox.getByRole('button', { name: 'Pause simulation' })).toBeVisible();
  await expect(sandbox.getByRole('button', { name: /^Speed: normal speed/ })).toBeVisible();
});

test('a challenge runs over the sandbox and is saved when met', async ({ page }) => {
  await page.goto('./#/learn/first-system');
  await page.getByRole('button', { name: 'Start: Find the breaking point' }).click();
  const sandbox = page.getByRole('region', { name: 'First system sandbox' });
  await expect(hud(sandbox).getByText('Find the breaking point')).toBeVisible();
  await fastForward(sandbox);

  // Flood three servers; drops follow within a few seconds.
  const traffic = sandbox.getByRole('slider', { name: 'Traffic' });
  await traffic.focus();
  await page.keyboard.press('End');
  // The sim only runs at frame rate, so on a busy machine the first drop can take a while.
  await expect(hud(sandbox).getByText(/^Found it/)).toBeVisible({ timeout: 30_000 });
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

test('caching sandbox changes policy and runs a batch scan', async ({ page }) => {
  await page.goto('./#/learn/caching');
  const sandbox = page.getByRole('region', { name: 'Cache sandbox' });
  await sandbox.scrollIntoViewIfNeeded();

  const policy = sandbox.getByRole('radiogroup', { name: 'Eviction policy' });
  await policy.getByRole('radio', { name: /Least recently used/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(policy.getByRole('radio', { name: /Least frequently used/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  const ttl = sandbox.getByRole('slider', { name: 'Time to live' });
  await ttl.focus();
  await page.keyboard.press('ArrowRight');
  await expect(ttl).toHaveAttribute('aria-valuetext', '2 s');

  await sandbox.getByRole('button', { name: 'Run a batch scan' }).click();
  // The sim pauses while its canvas is off-screen, which it is on phones down by the buttons.
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(sandbox.getByRole('button', { name: 'Scan running...' })).toBeDisabled();
  await expect(sandbox.getByText(/least frequently used eviction/)).toBeAttached({
    timeout: 5000,
  });
});

test('coalescing gets the caching stampede challenge done', async ({ page }) => {
  await page.goto('./#/learn/caching');
  await page.getByRole('button', { name: 'Start: Stop the stampede' }).click();
  const sandbox = page.getByRole('region', { name: 'Cache sandbox' });
  await fastForward(sandbox);

  const traffic = sandbox.getByRole('slider', { name: 'Traffic' });
  await traffic.focus();
  await page.keyboard.press('End');
  await sandbox.getByRole('switch', { name: 'Coalesce misses for the same key' }).click();
  // The challenge wants a warm cache to lose, and the sim runs at frame rate,
  // so restart until it counts (on a fast machine, the first try).
  await expect(async () => {
    await sandbox.locator('canvas').scrollIntoViewIfNeeded();
    await page.waitForTimeout(2000);
    await sandbox.getByRole('button', { name: 'Restart the cache' }).click();
    await sandbox.locator('canvas').scrollIntoViewIfNeeded();
    // Notes crossfade, so the previous one or two can still be on the page.
    await expect(
      hud(sandbox)
        .getByText(/Cache restarted|every key fetched once|nothing wasted/)
        .first(),
    ).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 45_000 });
  await expect(hud(sandbox).getByText('Cold cache, heavy traffic, nothing wasted.')).toBeVisible({
    timeout: 30_000,
  });
});

test('rate limiting sandbox switches algorithm and sends an edge burst', async ({ page }) => {
  await page.goto('./#/learn/rate-limiting');
  const sandbox = page.getByRole('region', { name: 'Rate limiter sandbox' });
  await sandbox.scrollIntoViewIfNeeded();

  const bucket = sandbox.getByRole('slider', { name: 'Bucket size' });
  await expect(bucket).toHaveAttribute('aria-valuetext', 'Windows have no bucket');

  const algorithm = sandbox.getByRole('radiogroup', { name: 'Algorithm' });
  await algorithm.getByRole('radio', { name: /Fixed window/ }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(algorithm.getByRole('radio', { name: /Token bucket/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(bucket).toHaveAttribute('aria-valuetext', '10 tokens');

  await sandbox.getByRole('button', { name: 'Burst at the window edge' }).click();
  // The sim pauses while its canvas is off-screen, which it is on phones down by the buttons.
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(sandbox.getByText(/A token bucket limiter allows 10 requests/)).toBeAttached({
    timeout: 5000,
  });
});

test('queue sandbox blocks the producer when there is no room', async ({ page }) => {
  await page.goto('./#/learn/queues');
  const sandbox = page.getByRole('region', { name: 'Queue sandbox' });
  await sandbox.scrollIntoViewIfNeeded();

  const room = sandbox.getByRole('slider', { name: 'Room in the queue' });
  await expect(room).toHaveAttribute('aria-valuetext', 'No limit');
  const policy = sandbox.getByRole('radiogroup', { name: 'When the queue is full' });
  await policy.getByRole('radio', { name: /Keep everything/ }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(policy.getByRole('radio', { name: /Block/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(room).toHaveAttribute('aria-valuetext', '20 messages');

  await sandbox.getByRole('button', { name: 'Send a rush' }).click();
  // The sim pauses while its canvas is off-screen, which it is on phones down by the buttons.
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(sandbox.getByText(/The producer is paused until there is room/)).toBeAttached({
    timeout: 15_000,
  });
});

test('more consumers get the clear the rush challenge done', async ({ page }) => {
  await page.goto('./#/learn/queues');
  await page.getByRole('button', { name: 'Start: Clear the rush' }).click();
  const sandbox = page.getByRole('region', { name: 'Queue sandbox' });
  await fastForward(sandbox);

  await sandbox.getByRole('slider', { name: 'Consumers' }).focus();
  await page.keyboard.press('End');
  await sandbox.getByRole('button', { name: 'Send a rush' }).click();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/^All 30 finished in/)).toBeVisible({ timeout: 30_000 });
});

test('a sliding window gets the hold the line challenge done', async ({ page }) => {
  await page.goto('./#/learn/rate-limiting');
  await page.getByRole('button', { name: 'Start: Hold the line' }).click();
  const sandbox = page.getByRole('region', { name: 'Rate limiter sandbox' });
  await fastForward(sandbox);

  const algorithm = sandbox.getByRole('radiogroup', { name: 'Algorithm' });
  await algorithm.getByRole('radio', { name: /Fixed window/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(algorithm.getByRole('radio', { name: /Sliding window/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await sandbox.getByRole('button', { name: 'Burst at the window edge' }).click();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(
    hud(sandbox).getByText('Never more than 10 in any second, edge or no edge.'),
  ).toBeVisible({ timeout: 30_000 });
});

test('index sandbox adds rows until the table is full', async ({ page }) => {
  await page.goto('./#/learn/database-indexes');
  const sandbox = page.getByRole('region', { name: 'Index sandbox' });
  await fastForward(sandbox);

  const add = sandbox.getByRole('button', { name: 'Add 10 rows' });
  for (let batch = 0; batch < 3; batch += 1) await add.click();
  // The sim pauses while its canvas is off-screen, which it is on phones down by the buttons.
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(sandbox.getByText(/The table is full at 60 rows/)).toBeVisible();
  await expect(add).toBeDisabled();
  await expect(sandbox.getByText(/The table has 60 rows on 20 pages/)).toBeAttached({
    timeout: 45_000,
  });
});

test('a wide query gets the make the index lose challenge done', async ({ page }) => {
  await page.goto('./#/learn/database-indexes');
  await page.getByRole('button', { name: 'Start: Make the index lose' }).click();
  const sandbox = page.getByRole('region', { name: 'Index sandbox' });
  await fastForward(sandbox);

  await sandbox.getByRole('slider', { name: 'Rows the query finds' }).focus();
  await page.keyboard.press('End');
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Fetching rows one by one added up/)).toBeVisible({
    timeout: 30_000,
  });
  // A long note has to wrap; it must never make the page scroll sideways on a phone.
  const overflow = await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  );
  expect(overflow).toBe(0);
});

test('a crash without the log gets the make a crash hurt challenge done', async ({ page }) => {
  test.slow();
  await page.goto('./#/learn/lsm-trees');
  await page.getByRole('button', { name: 'Start: Make a crash hurt' }).click();
  const sandbox = page.getByRole('region', { name: 'LSM tree sandbox' });

  await sandbox.getByRole('switch', { name: 'Write to the log' }).click();
  // One write a second leaves time to crash before memory fills up and is flushed.
  await sandbox.getByRole('slider', { name: 'Writes' }).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  // Memory may still be flushed right before the click; then wait for it to fill and crash again.
  await expect(async () => {
    await sandbox.locator('canvas').scrollIntoViewIfNeeded();
    await expect(hud(sandbox).getByText(/Crash it now/)).toBeVisible({ timeout: 15_000 });
    await sandbox.getByRole('button', { name: 'Crash the server' }).click();
    await sandbox.locator('canvas').scrollIntoViewIfNeeded();
    await expect(hud(sandbox).getByText(/values gone\. They were only in memory/)).toBeVisible();
  }).toPass();
});

test('Bloom filters rule out a pile of tables', async ({ page }) => {
  await page.goto('./#/learn/lsm-trees');
  await page.getByRole('button', { name: 'Start: Nothing there' }).click();
  const sandbox = page.getByRole('region', { name: 'LSM tree sandbox' });
  await fastForward(sandbox);

  const target = sandbox.getByRole('radiogroup', { name: 'Lookups ask for' });
  await target.getByRole('radio', { name: /Any key/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(target.getByRole('radio', { name: /Not there/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await sandbox.getByRole('switch', { name: 'Merge tables' }).click();
  await expect(sandbox.getByRole('slider', { name: 'Tables it takes to merge' })).toBeDisabled();
  await sandbox.getByRole('switch', { name: 'Bloom filters' }).click();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/tables ruled out with/)).toBeVisible({ timeout: 30_000 });
});

test('reading from followers that have the write gets the find your own writes challenge done', async ({
  page,
}) => {
  await page.goto('./#/learn/replication');
  await page.getByRole('button', { name: 'Start: Find your own writes' }).click();
  const sandbox = page.getByRole('region', { name: 'Replication sandbox' });
  await fastForward(sandbox);

  const reads = sandbox.getByRole('radiogroup', { name: 'Reads go to' });
  await reads.getByRole('radio', { name: 'Any follower' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(
    reads.getByRole('radio', { name: 'Followers that have your write' }),
  ).toHaveAttribute('aria-checked', 'true');
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/12 reads, all fresh/)).toBeVisible({ timeout: 30_000 });
});

test('waiting for a follower keeps saved writes through a leader crash', async ({ page }) => {
  await page.goto('./#/learn/replication');
  await page.getByRole('button', { name: 'Start: Keep the promise' }).click();
  const sandbox = page.getByRole('region', { name: 'Replication sandbox' });
  await fastForward(sandbox);

  await sandbox
    .getByRole('radiogroup', { name: 'A write is saved when' })
    .getByRole('radio', { name: 'One follower has it' })
    .click();
  for (const slider of ['Writes', 'Time to reach a follower']) {
    await sandbox.getByRole('slider', { name: slider }).focus();
    await page.keyboard.press('End');
  }
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  // Saves this slow mean the new settings are in effect and several writes are on their way.
  // Only the readout will do: the delay slider shows "2.0 s" as soon as it is moved.
  const saveTime = sandbox.getByRole('definition').first();
  await expect(saveTime.getByText(/^(1\.[5-9]|2\.\d) s$/).first()).toBeAttached({
    timeout: 30_000,
  });
  await sandbox.getByRole('button', { name: 'Crash the leader' }).click();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/nobody had been told they were saved/)).toBeVisible({
    timeout: 30_000,
  });

  const back = sandbox.getByRole('button', { name: 'Bring A back' });
  await back.click();
  await expect(sandbox.getByRole('button', { name: 'Bring it back' })).toBeAttached();
});

test('a ring makes room for a server without moving most keys', async ({ page }) => {
  await page.goto('./#/learn/sharding');
  await page.getByRole('button', { name: 'Start: Make room' }).click();
  const sandbox = page.getByRole('region', { name: 'Sharding sandbox' });
  await fastForward(sandbox);

  const add = sandbox.getByRole('button', { name: 'Add a server' });
  await add.click();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/keys had to move/)).toBeVisible();

  const points = sandbox.getByRole('slider', { name: 'Points per server' });
  const rule = sandbox.getByRole('radiogroup', { name: 'Which server gets a key' });
  await expect(points).toBeDisabled();
  await rule.getByRole('radio', { name: 'Remainder' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(rule.getByRole('radio', { name: 'Hash ring' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(points).toBeEnabled();
  await add.click();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/all of them to the new server/)).toBeVisible({
    timeout: 30_000,
  });
  // Six servers are all there are.
  await expect(add).toBeDisabled();
});

test('a viral key is calmed by sharing it, not by more servers', async ({ page }) => {
  await page.goto('./#/learn/sharding');
  await page.getByRole('button', { name: 'Start: Gone viral' }).click();
  const sandbox = page.getByRole('region', { name: 'Sharding sandbox' });
  await fastForward(sandbox);

  await sandbox.getByRole('switch', { name: 'One key goes viral' }).click();
  await sandbox.getByRole('button', { name: 'Add a server' }).click();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/only moves the problem/)).toBeVisible();

  await sandbox.getByRole('slider', { name: 'Keep the viral key on' }).focus();
  await page.keyboard.press('End');
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/4 servers share the viral key/)).toBeVisible({
    timeout: 30_000,
  });
});

test('a key puts orders back in order', async ({ page }) => {
  await page.goto('./#/learn/kafka-basics');
  await page.getByRole('button', { name: 'Start: First things first' }).click();
  const sandbox = page.getByRole('region', { name: 'Kafka sandbox' });
  await fastForward(sandbox);
  await expect(hud(sandbox).getByText(/What has to stay together/)).toBeVisible();

  const route = sandbox.getByRole('radiogroup', { name: 'Where a message goes' });
  await route.getByRole('radio', { name: 'Any partition' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(route.getByRole('radio', { name: 'By order number' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Every order was placed, paid, packed/)).toBeVisible({
    timeout: 30_000,
  });
});

test('a rush needs partitions as well as consumers', async ({ page }) => {
  await page.goto('./#/learn/kafka-basics');
  await page.getByRole('button', { name: 'Start: Rush hour' }).click();
  const sandbox = page.getByRole('region', { name: 'Kafka sandbox' });
  await fastForward(sandbox);

  await sandbox.getByRole('slider', { name: 'Shipping team' }).focus();
  await page.keyboard.press('End');
  await sandbox.getByRole('slider', { name: 'Messages' }).focus();
  for (let i = 0; i < 8; i += 1) await page.keyboard.press('ArrowRight');
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/3 consumers with nothing to do/)).toBeVisible();

  const add = sandbox.getByRole('button', { name: 'Add a partition' });
  for (let i = 0; i < 3; i += 1) await add.click();
  await expect(add).toBeDisabled();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/6 consumers busy on 6 partitions/)).toBeVisible({
    timeout: 45_000,
  });
});

test('a second team can read the topic from its first message', async ({ page }) => {
  await page.goto('./#/learn/kafka-basics');
  await page.getByRole('button', { name: 'Start: Nothing missed' }).click();
  const sandbox = page.getByRole('region', { name: 'Kafka sandbox' });
  await fastForward(sandbox);

  const reports = sandbox.getByRole('radiogroup', { name: 'A second team, reports' });
  await reports.getByRole('radio', { name: 'Start at the end' }).click();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/They are still in the topic/)).toBeVisible();
  await reports.getByRole('radio', { name: 'Start at the beginning' }).click();
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/shipping never noticed/)).toBeVisible({ timeout: 30_000 });
});

test('the server buttons know their limit while the scene is off screen', async ({ page }) => {
  await page.goto('./#/learn/sharding');
  const sandbox = page.getByRole('region', { name: 'Sharding sandbox' });
  const add = sandbox.getByRole('button', { name: 'Add a server' });
  await add.scrollIntoViewIfNeeded();
  // Asleep or paused, the scene sends no reports that could update the button.
  await page.evaluate('document.activeElement?.blur()');
  await page.keyboard.press('Space');
  await expect(sandbox.getByRole('button', { name: 'Play simulation' })).toBeAttached();
  for (let i = 0; i < 6 && (await add.isEnabled()); i += 1) await add.click();
  await expect(add).toBeDisabled();
});

test('checking the list keeps every payment at one charge through crashes', async ({ page }) => {
  await page.goto('./#/learn/kafka-delivery');
  await page.getByRole('button', { name: 'Start: Every payment once' }).click();
  const sandbox = page.getByRole('region', { name: 'Kafka delivery sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);

  /** Presses a button once the group is calm again, then looks at the scene so it goes on. */
  const press = async (name: string) => {
    await canvas.scrollIntoViewIfNeeded();
    const button = sandbox.getByRole('button', { name, exact: true });
    await expect(button).toBeEnabled({ timeout: 20_000 });
    // The button switches off for a moment now, but at 4x that can be over before anyone looks.
    await button.click();
    await canvas.scrollIntoViewIfNeeded();
  };

  await press('Crash one');
  await expect(hud(sandbox).getByText(/so it was charged again/)).toBeVisible({ timeout: 20_000 });

  await sandbox.getByRole('switch', { name: 'Check the list of charges first' }).click();
  for (let crash = 1; crash <= 3; crash += 1) {
    await press('Start one');
    await press('Crash one');
    const note = crash < 3 ? `${crash} of 3 without harm` : 'charged exactly once';
    await expect(hud(sandbox).getByText(new RegExp(note))).toBeVisible({ timeout: 20_000 });
  }
});

test('a handover can leave most partitions running', async ({ page }) => {
  await page.goto('./#/learn/kafka-delivery');
  await page.getByRole('button', { name: 'Start: Keep reading' }).click();
  const sandbox = page.getByRole('region', { name: 'Kafka delivery sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);

  await sandbox.getByRole('button', { name: 'Start one', exact: true }).click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/All 6 stood still/)).toBeVisible({ timeout: 20_000 });

  const style = sandbox.getByRole('radiogroup', { name: 'When partitions are handed out again' });
  await style.getByRole('radio', { name: 'Stop everybody' }).focus();
  await page.keyboard.press('ArrowDown');
  for (const [at, name] of ['Stop one', 'Start one', 'Stop one'].entries()) {
    await canvas.scrollIntoViewIfNeeded();
    const button = sandbox.getByRole('button', { name, exact: true });
    await expect(button).toBeEnabled({ timeout: 20_000 });
    await button.click();
    await canvas.scrollIntoViewIfNeeded();
    const note = at < 2 ? `${at + 1} of 3 changes were smooth` : 'most partitions never noticed';
    await expect(hud(sandbox).getByText(new RegExp(note))).toBeVisible({ timeout: 20_000 });
  }
});

test('a tie lasts until chance breaks it', async ({ page }) => {
  await page.goto('./#/learn/raft-election');
  await page.getByRole('button', { name: 'Start: Break the tie' }).click();
  const sandbox = page.getByRole('region', { name: 'Raft election sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);

  const crash = sandbox.getByRole('button', { name: 'Crash the leader' });
  await canvas.scrollIntoViewIfNeeded();
  await expect(crash).toBeEnabled({ timeout: 20_000 });
  const chance = sandbox.getByRole('slider', { name: 'Chance adds up to' });
  await chance.focus();
  await page.keyboard.press('Home');
  await crash.click();
  await expect(crash).toBeDisabled();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/at the same moment, forever/)).toBeVisible({
    timeout: 30_000,
  });

  await chance.focus();
  await page.keyboard.press('End');
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Chance did that/)).toBeVisible({ timeout: 30_000 });
});

test('a leader that slept through an election steps down', async ({ page }) => {
  await page.goto('./#/learn/raft-election');
  const sandbox = page.getByRole('region', { name: 'Raft election sandbox' });
  const canvas = sandbox.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  await fastForward(sandbox);

  const freeze = sandbox.getByRole('button', { name: 'Freeze the leader' });
  await canvas.scrollIntoViewIfNeeded();
  await expect(freeze).toBeEnabled({ timeout: 20_000 });
  await freeze.click();
  await expect(freeze).toBeDisabled();
  await canvas.scrollIntoViewIfNeeded();
  await expect(freeze).toBeEnabled({ timeout: 20_000 });

  // Paused, so the moment with two leaders can be looked at.
  await page.evaluate('document.activeElement?.blur()');
  await page.keyboard.press('Space');
  await sandbox.getByRole('button', { name: /^Wake [A-E] up$/ }).click();
  await expect(sandbox.getByText(/still thinks it leads/)).toBeAttached();
  await page.evaluate('document.activeElement?.blur()');
  await page.keyboard.press('Space');
  await canvas.scrollIntoViewIfNeeded();
  await expect(sandbox.getByText(/All 5 servers are running/)).toBeAttached({ timeout: 20_000 });
  await expect(sandbox.getByText(/still thinks it leads/)).toHaveCount(0, { timeout: 20_000 });
});

test('a cut off leader collects writes, and loses them when the network is back', async ({
  page,
}) => {
  await page.goto('./#/learn/raft-log');
  await page.getByRole('button', { name: 'Start: Talking to itself' }).click();
  const sandbox = page.getByRole('region', { name: 'Raft log sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);

  const cut = sandbox.getByRole('button', { name: 'Cut off the leader and one more' });
  const reconnect = sandbox.getByRole('button', { name: 'Reconnect' });
  await cut.click();
  await expect(cut).toBeDisabled();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Reconnect the network/)).toBeVisible({ timeout: 30_000 });
  await expect(sandbox.getByText(/still leads an older term/)).toBeAttached({ timeout: 20_000 });
  await reconnect.click();
  await expect(reconnect).toBeDisabled();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/writes thrown away, and no client/)).toBeVisible({
    timeout: 30_000,
  });
});

test('clients do not notice two missing followers', async ({ page }) => {
  await page.goto('./#/learn/raft-log');
  await page.getByRole('button', { name: 'Start: Nobody notices' }).click();
  const sandbox = page.getByRole('region', { name: 'Raft log sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);

  const crash = sandbox.getByRole('button', { name: 'Crash a follower' });
  await crash.click();
  await crash.click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Now bring both back/)).toBeVisible({ timeout: 30_000 });
  await sandbox.getByRole('button', { name: 'Bring D back' }).click();
  await sandbox.getByRole('button', { name: 'Bring E back' }).click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/the other two caught up/)).toBeVisible({ timeout: 30_000 });
});

test('two ticket offices that never say no sell seats twice', async ({ page }) => {
  await page.goto('./#/learn/cap-partitions');
  await page.getByRole('button', { name: 'Start: Never say no' }).click();
  const sandbox = page.getByRole('region', { name: 'Ticket office sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);

  await sandbox.getByRole('radio', { name: 'Sell anyway' }).click();
  const cut = sandbox.getByRole('button', { name: 'Cut the line' });
  const reconnect = sandbox.getByRole('button', { name: 'Reconnect' });
  await cut.click();
  await expect(cut).toBeDisabled();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Now reconnect/)).toBeVisible({ timeout: 30_000 });
  await reconnect.click();
  await expect(reconnect).toBeDisabled();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Nobody heard a no/)).toBeVisible({ timeout: 30_000 });
});

test('fixed shares keep the ticket offices open and right', async ({ page }) => {
  await page.goto('./#/learn/cap-partitions');
  await page.getByRole('button', { name: 'Start: Open and right' }).click();
  const sandbox = page.getByRole('region', { name: 'Ticket office sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);

  // The strict rule first: correct, but nothing is sold.
  await sandbox.getByRole('button', { name: 'Cut the line' }).click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/nothing is sold either/)).toBeVisible();
  await sandbox.getByRole('radio', { name: 'Sell its own half' }).click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/sold, none twice\. The price/)).toBeVisible({
    timeout: 40_000,
  });
});

test('a crashed travel desk blocks walk-ins with locks, but not with a saga', async ({ page }) => {
  await page.goto('./#/learn/distributed-transactions');
  await page.getByRole('button', { name: 'Start: Not their problem' }).click();
  const sandbox = page.getByRole('region', { name: 'Travel desk sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);
  const crash = sandbox.getByRole('button', { name: 'Crash the desk' });
  const restart = sandbox.getByRole('button', { name: 'Bring it back' });

  await crash.click();
  await expect(crash).toBeDisabled();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/walk-ins wait\. Bring it back/)).toBeVisible({
    timeout: 30_000,
  });
  await restart.click();
  await expect(restart).toBeDisabled();

  await sandbox.getByRole('radio', { name: 'Saga' }).click();
  await crash.click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/No walk-in noticed a thing/)).toBeVisible({
    timeout: 30_000,
  });
});

test('a saga that starts with the risky step has nothing to undo', async ({ page }) => {
  await page.goto('./#/learn/distributed-transactions');
  await page.getByRole('button', { name: 'Start: Nothing to undo' }).click();
  const sandbox = page.getByRole('region', { name: 'Travel desk sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);

  await sandbox.getByRole('radio', { name: 'Saga' }).click();
  await sandbox.getByRole('slider', { name: 'Trips that find no car' }).focus();
  await page.keyboard.press('End');
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/2 bookings had to be undone/)).toBeVisible({
    timeout: 30_000,
  });
  await sandbox.getByRole('radio', { name: 'Car first' }).click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/nothing to take back/)).toBeVisible({ timeout: 40_000 });
});

test('a short dns answer moves visitors off a broken edge in time', async ({ page }) => {
  await page.goto('./#/learn/cdn-dns');
  await page.getByRole('button', { name: 'Start: Somewhere else, quickly' }).click();
  const sandbox = page.getByRole('region', { name: 'Edge network sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);

  await sandbox.getByRole('slider', { name: 'DNS answers live' }).focus();
  await page.keyboard.press('Home');
  await sandbox.getByRole('button', { name: 'Break far' }).click();
  await expect(sandbox.getByRole('button', { name: 'Break near' })).toBeDisabled();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Visitors were on another edge after/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(sandbox.getByRole('button', { name: 'Repair far' })).toBeVisible();
});

test('a purge gets an update out while copies live long', async ({ page }) => {
  await page.goto('./#/learn/cdn-dns');
  await page.getByRole('button', { name: 'Start: Everyone gets the new one' }).click();
  const sandbox = page.getByRole('region', { name: 'Edge network sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);
  const publish = sandbox.getByRole('button', { name: 'Publish an update' });

  await canvas.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  await publish.click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/still got the old version/)).toBeVisible({
    timeout: 30_000,
  });
  // At four times the speed, a slow click in between would already be too late.
  await sandbox.getByRole('button', { name: 'Pause simulation' }).click();
  await publish.click();
  await sandbox.getByRole('button', { name: 'Purge the edges' }).click();
  await sandbox.getByRole('button', { name: 'Play simulation' }).click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Long copies and a fresh site|Nobody saw/)).toBeVisible({
    timeout: 30_000,
  });
});

test('coalescing keeps a launch to one trip per edge', async ({ page }) => {
  await page.goto('./#/learn/cdn-dns');
  await page.getByRole('button', { name: 'Start: One trip per edge' }).click();
  const sandbox = page.getByRole('region', { name: 'Edge network sandbox' });
  const canvas = sandbox.locator('canvas');
  await fastForward(sandbox);
  const launch = sandbox.getByRole('button', { name: 'Launch a new file' });

  await launch.click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/Every early visitor went all the way/)).toBeVisible({
    timeout: 30_000,
  });
  await sandbox.getByRole('switch', { name: /Request coalescing/ }).click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(launch).toBeEnabled({ timeout: 30_000 });
  await launch.click();
  await canvas.scrollIntoViewIfNeeded();
  await expect(hud(sandbox).getByText(/for the whole crowd/)).toBeVisible({ timeout: 30_000 });
});

/** Every lesson and the name of its sandbox. Update when a lesson is added. */
const SANDBOXES = [
  { path: 'first-system', sandbox: 'First system sandbox' },
  { path: 'load-balancing', sandbox: 'Load balancer sandbox' },
  { path: 'caching', sandbox: 'Cache sandbox' },
  { path: 'rate-limiting', sandbox: 'Rate limiter sandbox' },
  { path: 'queues', sandbox: 'Queue sandbox' },
  { path: 'database-indexes', sandbox: 'Index sandbox' },
  { path: 'lsm-trees', sandbox: 'LSM tree sandbox' },
  { path: 'replication', sandbox: 'Replication sandbox' },
  { path: 'sharding', sandbox: 'Sharding sandbox' },
  { path: 'kafka-basics', sandbox: 'Kafka sandbox' },
  { path: 'kafka-delivery', sandbox: 'Kafka delivery sandbox' },
  { path: 'raft-election', sandbox: 'Raft election sandbox' },
  { path: 'raft-log', sandbox: 'Raft log sandbox' },
  { path: 'cap-partitions', sandbox: 'Ticket office sandbox' },
  { path: 'distributed-transactions', sandbox: 'Travel desk sandbox' },
  { path: 'cdn-dns', sandbox: 'Edge network sandbox' },
] as const;

for (const { path, sandbox: name } of SANDBOXES) {
  test(`starting a challenge in ${path} brings the keyboard to the sandbox`, async ({ page }) => {
    await page.goto(`./#/learn/${path}`);
    await page
      .getByRole('button', { name: /^Start: / })
      .first()
      .press('Enter');
    const sandbox = page.getByRole('region', { name });
    await expect(sandbox).toBeFocused();
    // The page scrolls up to it too. A cut off scroll would leave the sim asleep off screen.
    await expect(sandbox.locator('canvas')).toBeInViewport({ ratio: 0.5 });
    // The time shortcuts work straight away, and the next Tab is inside the sandbox.
    await page.keyboard.press('Space');
    await expect(sandbox.getByRole('button', { name: 'Play simulation' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(sandbox.getByRole('button', { name: 'Stop challenge' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(sandbox).toBeFocused();
    const overflow = await page.evaluate(
      'document.documentElement.scrollWidth - document.documentElement.clientWidth',
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test('a change made while paused shows at once and keeps the focus', async ({ page }) => {
  await page.goto('./#/learn/replication');
  const sandbox = page.getByRole('region', { name: 'Replication sandbox' });
  await sandbox.scrollIntoViewIfNeeded();
  await sandbox.getByRole('button', { name: 'Pause simulation' }).click();

  const crash = sandbox.getByRole('button', { name: 'Crash a follower' });
  await crash.press('Enter');
  await sandbox.locator('canvas').scrollIntoViewIfNeeded();
  // Nothing has ticked, yet the sandbox knows the server is down.
  await expect(sandbox.getByRole('button', { name: 'Bring C back' })).toBeAttached();
  await expect(sandbox.getByText(/Server C is down/)).toBeAttached();
  await expect(crash).toBeDisabled();
  await expect(crash).toBeFocused();
  await expect(sandbox.getByRole('button', { name: 'Play simulation' })).toBeAttached();
});

test('the quiz can be taken with the keyboard alone', async ({ page }) => {
  await page.goto('./#/learn/first-system');
  await page.getByRole('button', { name: 'About 9 requests/s', exact: true }).press('Enter');
  await expect(page.getByRole('button', { name: 'Next question' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Question 2 of 3')).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 3, name: /./ }).and(page.locator(':focus')),
  ).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Next question' })).toBeFocused();
});
