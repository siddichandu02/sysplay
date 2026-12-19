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
