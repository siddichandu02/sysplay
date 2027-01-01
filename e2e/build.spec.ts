/**
 * The design board, used the way learners do: with the mouse or a finger on
 * the pointer tests, and with nothing but the keyboard on the others. Then the
 * traffic that runs through it: overload, repair and breaking things.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

/** Opens the page and waits until the example has settled on the board. */
async function openBoard(page: Page): Promise<Locator> {
  await page.goto('./#/build');
  const board = page.getByRole('group', { name: 'Design board' });
  await expect(part(board, 'client-1')).toBeVisible();
  return board;
}

const part = (board: Locator, id: string) => board.locator(`[data-part="${id}"]`);
const status = (page: Page) => page.getByTestId('design-status').last();

/** Middle of an element in the window. */
async function middle(target: Locator): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox();
  if (!box) throw new Error('Nothing to point at');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Drags from the middle of one element to a point. */
async function drag(page: Page, from: Locator, to: { x: number; y: number }): Promise<void> {
  const start = await middle(from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

test('a component dropped on the board snaps into a cell and can be connected', async ({
  page,
}) => {
  const board = await openBoard(page);
  await expect(status(page)).toContainText('Every request gets an answer.');
  await board.scrollIntoViewIfNeeded();

  // The last cell on the board is free in the example, whichever way round it is.
  const box = await board.boundingBox();
  if (!box) throw new Error('The board has no size');
  const nearCorner = { x: box.x + box.width * 0.9, y: box.y + box.height * 0.9 };
  await drag(page, page.getByRole('button', { name: 'Add a cache' }), nearCorner);
  await expect(part(board, 'cache-1')).toHaveAccessibleName('Cache, column 8, row 5');
  await expect(status(page)).toHaveText('No requests reach Cache yet.');

  // Pull the dot of a server over to the cache once that has stopped moving.
  await expect(async () => {
    const before = await middle(part(board, 'cache-1'));
    await page.waitForTimeout(150);
    expect(await middle(part(board, 'cache-1'))).toEqual(before);
  }).toPass();
  await drag(page, board.locator('[data-port="server-2"]'), await middle(part(board, 'cache-1')));
  await expect(status(page)).toContainText('Every request gets an answer.');
  await expect(page.getByRole('button', { name: 'Disconnect Cache' })).toBeVisible();
});

test('a connection that makes no sense is refused with a reason', async ({ page }) => {
  const board = await openBoard(page);
  await board.locator('[data-port="client-1"]').click();
  await part(board, 'database-1').click();
  await expect(status(page)).toHaveText(
    'A client sends requests to a load balancer, server or cache.',
  );
  await page.keyboard.press('Escape');
});

test('the whole board works from the keyboard', async ({ page }) => {
  const board = await openBoard(page);
  await page.getByRole('button', { name: 'Clear' }).press('Enter');
  await expect(board.getByText('Drag a client here to begin')).toBeVisible();

  await page.getByRole('button', { name: 'Add a client' }).press('Enter');
  await page.getByRole('button', { name: 'Add a server' }).press('Enter');
  await expect(status(page)).toHaveText('No requests reach Server yet.');

  // Escape lets go of a connection that was started from the keyboard.
  await part(board, 'client-1').focus();
  await page.keyboard.press('c');
  await expect(page.locator('p[role="status"]')).toContainText('Connecting Client.');
  await page.keyboard.press('Escape');
  await expect(page.locator('p[role="status"]')).toHaveText('Connection cancelled.');

  // Connect: C, an arrow to aim, Enter.
  await part(board, 'client-1').focus();
  await page.keyboard.press('c');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('Requests get through, but nothing stores the data yet.');
  await expect(page.locator('p[role="status"]')).toContainText(
    'Client now sends requests to Server.',
  );

  const name = await part(board, 'client-1').getAttribute('aria-label');
  await page.keyboard.press('ArrowDown');
  await expect(part(board, 'client-1')).not.toHaveAttribute('aria-label', name ?? '');
  await expect(part(board, 'client-1')).toBeFocused();

  await page.keyboard.press('Delete');
  await expect(part(board, 'client-1')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(part(board, 'client-1')).toBeVisible();
  // Undo says what came back, not only that something did.
  await expect(page.locator('p[role="status"]')).toContainText('Undone: Client added.');
});

test('the design is still there after a reload', async ({ page }) => {
  let board = await openBoard(page);
  await page.getByRole('button', { name: 'Add a queue' }).click();
  await expect(part(board, 'queue-1')).toBeVisible();
  await page.reload();
  board = page.getByRole('group', { name: 'Design board' });
  await expect(part(board, 'queue-1')).toBeVisible();
});

test('undo in the search field stays in the search field', async ({ page }) => {
  const board = await openBoard(page);
  await page.getByRole('button', { name: 'Add a queue' }).click();
  await expect(part(board, 'queue-1')).toBeVisible();

  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox');
  await search.pressSequentially('cache');
  await search.press('Control+z');
  await page.keyboard.press('Escape');
  await expect(search).toBeHidden();
  await expect(part(board, 'queue-1')).toBeVisible();
});

/** Sets the traffic slider by its position; 4 is 1,000 requests a second and 6 is 2,000. */
async function setTraffic(page: Page, stop: number): Promise<void> {
  await page.getByRole('slider', { name: 'Traffic', exact: true }).fill(String(stop));
}

/** The number next to a readout's label. */
const readout = (page: Page, label: string) =>
  page
    .getByRole('term')
    .filter({ hasText: label })
    .locator('xpath=following-sibling::dd[1]')
    .locator('.sr-only');

test('too much traffic shows the bottleneck, and another server relieves it', async ({ page }) => {
  // One server on its own: 2,000 requests a second are twice what it can take.
  await page.addInitScript(() => {
    if (localStorage.getItem('sysplay.design')) return;
    const cell = (col: number, row: number) => ({ col, row });
    localStorage.setItem(
      'sysplay.design',
      JSON.stringify({
        parts: [
          { id: 'client-1', kind: 'client', cell: cell(0, 2) },
          { id: 'balancer-1', kind: 'balancer', cell: cell(2, 2) },
          { id: 'server-1', kind: 'server', cell: cell(4, 1) },
        ],
        links: [
          { from: 'client-1', to: 'balancer-1' },
          { from: 'balancer-1', to: 'server-1' },
        ],
      }),
    );
  });
  const board = await openBoard(page);
  await setTraffic(page, 5);
  await board.scrollIntoViewIfNeeded();
  await expect(status(page)).toHaveText(
    'Server is the bottleneck: it gets 1,500 requests a second and can handle 1,000.',
  );
  await expect(board.locator('[data-tag]')).toHaveText('150%');
  await expect(readout(page, 'Failed requests')).not.toHaveText('0%');

  await page.getByRole('button', { name: 'Add a server' }).press('Enter');
  await part(board, 'balancer-1').focus();
  await page.keyboard.press('c');
  await part(board, 'server-2').click();
  await expect(readout(page, 'Failed requests')).toHaveText('0%', { timeout: 15_000 });
  await expect(board.locator('[data-tag]')).toHaveCount(0);
});

test('a broken server is noticed and worked around, all from the keyboard', async ({ page }) => {
  const board = await openBoard(page);
  await setTraffic(page, 3);
  await part(board, 'server-1').focus();
  await page.keyboard.press('b');
  await expect(part(board, 'server-1')).toHaveAccessibleName(/broken/);
  await expect(status(page)).toContainText('Server 1 is broken, and');
  await expect(status(page)).toHaveText(
    'Server 1 is broken, but every request still gets an answer.',
    { timeout: 15_000 },
  );
  await page.keyboard.press('b');
  await expect(status(page)).toContainText('Every request gets an answer.');
});

test('paused traffic still answers to changes', async ({ page }) => {
  const board = await openBoard(page);
  await page.getByRole('button', { name: 'Pause simulation' }).click();
  await expect(page.getByRole('button', { name: 'Play simulation' })).toBeVisible();
  await part(board, 'database-1').click();
  await page.getByRole('button', { name: 'Break', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Repair', exact: true })).toBeVisible();
  await expect(part(board, 'database-1')).toHaveAccessibleName(/broken/);
});
