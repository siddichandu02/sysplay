/**
 * Design board rules: where components land and how they are numbered, which
 * links are allowed (no copies, no circles), the sentences that describe a
 * design or an edit, safe parsing of a saved design, and random edit walks.
 */
import { describe, expect, it } from 'vitest';
import {
  addLink,
  addPart,
  describeDesign,
  describeEdit,
  EMPTY_DESIGN,
  GRID_COLS,
  GRID_ROWS,
  linkProblem,
  linkTargets,
  liveParts,
  MAX_PARTS,
  movePart,
  nextFreeCell,
  parseDesign,
  PART_KINDS,
  partById,
  partName,
  removeLink,
  removePart,
  STARTER_DESIGN,
  type Cell,
  type Design,
  type PartKind,
} from './design';

/** Adds components one after another in the first row. */
function rowOf(...kinds: PartKind[]): Design {
  return kinds.reduce<Design>(
    (design, kind, col) => addPart(design, kind, { col, row: 0 })?.design ?? design,
    EMPTY_DESIGN,
  );
}

const cellOf = (design: Design, id: string): Cell | undefined => partById(design, id)?.cell;

describe('placing components', () => {
  it('puts a component where asked and numbers it per kind', () => {
    const design = rowOf('server', 'server', 'cache');
    expect(design.parts.map((part) => part.id)).toEqual(['server-1', 'server-2', 'cache-1']);
    expect(cellOf(design, 'cache-1')).toEqual({ col: 2, row: 0 });
  });

  it('never puts two components in one cell', () => {
    let design = EMPTY_DESIGN;
    for (let i = 0; i < MAX_PARTS; i++) {
      design = addPart(design, 'server', { col: 3, row: 2 })?.design ?? design;
    }
    const cells = new Set(design.parts.map(({ cell }) => `${cell.col},${cell.row}`));
    expect(cells.size).toBe(MAX_PARTS);
    expect(addPart(design, 'server')).toBeNull();
  });

  it('stacks several of a kind in their usual column', () => {
    let design = EMPTY_DESIGN;
    for (let i = 0; i < 3; i++) design = addPart(design, 'server')?.design ?? design;
    expect(new Set(design.parts.map((part) => part.cell.col)).size).toBe(1);
  });

  it('reuses a number that was given up', () => {
    const design = removePart(rowOf('server', 'server'), 'server-1');
    expect(addPart(design, 'server')?.id).toBe('server-1');
  });

  it('moves next to a taken cell instead of onto it', () => {
    const design = movePart(rowOf('client', 'server'), 'client-1', { col: 1, row: 0 });
    expect(cellOf(design, 'client-1')).not.toEqual({ col: 1, row: 0 });
    expect(cellOf(design, 'server-1')).toEqual({ col: 1, row: 0 });
  });

  it('returns the same design when nothing moves', () => {
    const design = rowOf('client');
    expect(movePart(design, 'client-1', { col: 0, row: 0 })).toBe(design);
  });

  it('steps over taken cells and stops at the edge', () => {
    const design = rowOf('client', 'server', 'cache');
    expect(nextFreeCell(design, 'client-1', { col: 1, row: 0 })).toEqual({ col: 3, row: 0 });
    expect(nextFreeCell(design, 'client-1', { col: -1, row: 0 })).toBeNull();
    expect(nextFreeCell(design, 'client-1', { col: 0, row: -1 })).toBeNull();
  });

  it('shows a number only while there are several of a kind', () => {
    const design = rowOf('server', 'server', 'balancer');
    expect(design.parts.map((part) => partName(design, part))).toEqual([
      'Server 1',
      'Server 2',
      'Load balancer',
    ]);
  });
});

describe('linking components', () => {
  it('links, refuses a second copy, and unlinks', () => {
    const design = addLink(rowOf('client', 'server'), 'client-1', 'server-1');
    expect(design.links).toHaveLength(1);
    expect(linkProblem(design, 'client-1', 'server-1')).toMatch(/already/);
    expect(removeLink(design, 'client-1>server-1').links).toHaveLength(0);
  });

  it('explains why a link makes no sense', () => {
    const design = rowOf('client', 'server', 'database', 'queue');
    expect(linkProblem(design, 'database-1', 'server-1')).toMatch(/only answers/);
    expect(linkProblem(design, 'server-1', 'client-1')).toMatch(/start at a client/);
    expect(linkProblem(design, 'server-1', 'server-1')).toMatch(/itself/);
    expect(linkProblem(design, 'client-1', 'database-1')).toBe(
      'A client sends requests to a load balancer, server or cache.',
    );
    expect(linkProblem(design, 'queue-1', 'database-1')).toBe(
      'A queue sends requests to a server.',
    );
  });

  it('lists what a component could still connect to', () => {
    const design = addLink(rowOf('client', 'server', 'server'), 'client-1', 'server-1');
    expect(linkTargets(design, 'client-1').map((part) => part.id)).toEqual(['server-2']);
    expect(linkTargets(rowOf('database', 'server'), 'database-1')).toEqual([]);
  });

  it('never allows a circle', () => {
    let design = rowOf('server', 'server', 'server');
    design = addLink(design, 'server-1', 'server-2');
    design = addLink(design, 'server-2', 'server-3');
    expect(linkProblem(design, 'server-3', 'server-1')).toMatch(/circle/);
    expect(addLink(design, 'server-3', 'server-1')).toBe(design);
  });

  it('drops the links of a removed component', () => {
    const design = removePart(STARTER_DESIGN, 'balancer-1');
    expect(design.links.map((link) => link.id)).toEqual([
      'server-1>database-1',
      'server-2>database-1',
    ]);
  });
});

describe('reading a design', () => {
  it('counts only what a client can reach as live', () => {
    expect(Object.fromEntries(liveParts(STARTER_DESIGN))).toEqual({
      'client-1': 0,
      'balancer-1': 1,
      'server-1': 2,
      'server-2': 2,
      'database-1': 3,
    });
    expect(liveParts(removePart(STARTER_DESIGN, 'balancer-1')).size).toBe(1);
  });

  it('says what is missing, one thing at a time', () => {
    expect(describeDesign(EMPTY_DESIGN)).toMatch(/empty/);
    expect(describeDesign(rowOf('server'))).toMatch(/Add a client/);
    let design = rowOf('client', 'server');
    expect(describeDesign(design)).toBe('No requests reach Server yet.');
    design = addLink(design, 'client-1', 'server-1');
    expect(describeDesign(design)).toMatch(/nothing stores/);
    expect(describeDesign(rowOf('client'))).toMatch(/nowhere to send/);
    expect(describeDesign(STARTER_DESIGN)).toBe('Requests reach every component.');
  });
});

describe('describeEdit', () => {
  it('names the one thing an edit changed, either way round', () => {
    const fewer = removePart(STARTER_DESIGN, 'server-2');
    expect(describeEdit(STARTER_DESIGN, fewer)).toBe('Server 2 removed.');
    expect(describeEdit(fewer, STARTER_DESIGN)).toBe('Server 2 added.');

    const moved = movePart(STARTER_DESIGN, 'database-1', { col: 7, row: 4 });
    expect(describeEdit(STARTER_DESIGN, moved)).toBe('Database moved to column 8, row 5.');

    const unlinked = removeLink(STARTER_DESIGN, 'balancer-1>server-1');
    expect(describeEdit(STARTER_DESIGN, unlinked)).toBe(
      'Load balancer no longer sends requests to Server 1.',
    );
    expect(describeEdit(unlinked, STARTER_DESIGN)).toBe(
      'Load balancer now sends requests to Server 1.',
    );
  });

  it('sums up a wholesale change in counts', () => {
    expect(describeEdit(STARTER_DESIGN, EMPTY_DESIGN)).toBe('5 components removed.');
    expect(describeEdit(EMPTY_DESIGN, STARTER_DESIGN)).toBe('5 components added.');
    expect(describeEdit(rowOf('cache'), rowOf('server', 'queue'))).toBe(
      '2 components added and 1 removed.',
    );
    expect(describeEdit(STARTER_DESIGN, STARTER_DESIGN)).toBe('Nothing changed.');
  });
});

describe('parseDesign', () => {
  it('round-trips a design', () => {
    expect(parseDesign(JSON.stringify(STARTER_DESIGN))).toEqual(STARTER_DESIGN);
    expect(parseDesign(JSON.stringify(EMPTY_DESIGN))).toEqual(EMPTY_DESIGN);
  });

  it('gives up on things that are not a design', () => {
    for (const text of [null, '', 'nope', '4', 'null', '[]', '{"parts":3}']) {
      expect(parseDesign(text)).toBeNull();
    }
  });

  it('drops anything that breaks the rules and keeps the rest', () => {
    const at = (col: number, row: number) => ({ col, row });
    const text = JSON.stringify({
      parts: [
        { id: 'client-1', kind: 'client', cell: at(0, 0) },
        { id: 'server-1', kind: 'server', cell: at(0, 0) },
        { id: 'server-2', kind: 'server', cell: at(GRID_COLS, 0) },
        { id: 'server-x', kind: 'server', cell: at(1, 0) },
        { id: 'robot-1', kind: 'robot', cell: at(2, 0) },
        { id: 'server-3', kind: 'server', cell: at(3, GRID_ROWS - 1) },
        null,
      ],
      links: [
        { from: 'client-1', to: 'server-3' },
        { from: 'server-3', to: 'client-1' },
        { from: 'client-1', to: 'server-9' },
        'x',
      ],
    });
    const design = parseDesign(text);
    expect(design?.parts.map((part) => part.id)).toEqual(['client-1', 'server-3']);
    expect(design?.links.map((link) => link.id)).toEqual(['client-1>server-3']);
  });
});

describe('random editing', () => {
  it('keeps every rule whatever the order of edits', () => {
    // A tiny fixed pseudo-random walk is enough to mix all the edits.
    let state = 7;
    const pick = (n: number) => (state = (state * 48271) % 2147483647) % n;
    let design = EMPTY_DESIGN;
    for (let i = 0; i < 1500; i++) {
      const ids = design.parts.map((part) => part.id);
      const id = ids[pick(ids.length || 1)] ?? '';
      const other = ids[pick(ids.length || 1)] ?? '';
      const cell = { col: pick(GRID_COLS), row: pick(GRID_ROWS) };
      const action = pick(10);
      if (action < 3) {
        design = addPart(design, PART_KINDS[pick(6)] ?? 'server', cell)?.design ?? design;
      } else if (action < 5) design = movePart(design, id, cell);
      else if (action < 9) design = addLink(design, id, other);
      else design = removePart(design, id);

      expect(new Set(design.parts.map((p) => p.cell.col * 10 + p.cell.row)).size).toBe(
        design.parts.length,
      );
    }
    // Parsing replays every edit through the rules, so nothing may go missing.
    expect(parseDesign(JSON.stringify(design))).toEqual(design);
  });
});
