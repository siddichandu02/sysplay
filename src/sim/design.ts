/**
 * A system design as plain data: components sitting on a small grid, and the
 * one-way links between them. The "Design a system" page edits it, and it
 * knows nothing about pixels or pointers.
 *
 * Every edit is a pure function that returns a new design (or the same object
 * when nothing changed), which makes undo a list of old designs. The rules of
 * what may call what live here too, so the page only has to show the answer.
 *
 * Columns run in the direction requests travel. On a narrow screen the page
 * turns the whole grid, so column 0 is "where requests start", not "left".
 */

/** The kinds of component a design is built from. */
export type PartKind = 'client' | 'balancer' | 'server' | 'cache' | 'queue' | 'database';

/** All kinds, in the order requests usually meet them. */
export const PART_KINDS: readonly PartKind[] = [
  'client',
  'balancer',
  'server',
  'cache',
  'queue',
  'database',
];

/** Grid size: columns along the way requests travel, rows across it. */
export const GRID_COLS = 8;
export const GRID_ROWS = 5;

/** Most components in one design. Leaves enough free cells to move things around. */
export const MAX_PARTS = 24;

/** A place on the grid. */
export interface Cell {
  readonly col: number;
  readonly row: number;
}

/** One component of a design. */
export interface Part {
  /** Unique within the design, e.g. `server-2`. */
  readonly id: string;
  readonly kind: PartKind;
  /** Counts up per kind; shown when there is more than one of the kind. */
  readonly serial: number;
  readonly cell: Cell;
}

/** A one-way link: `from` sends requests to `to`. */
export interface DesignLink {
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

/** A whole design. At most one component per cell. */
export interface Design {
  readonly parts: readonly Part[];
  readonly links: readonly DesignLink[];
}

/** A design with nothing in it. */
export const EMPTY_DESIGN: Design = { parts: [], links: [] };

/** What a kind is called, what it does, and who it may send requests to. */
interface KindInfo {
  readonly label: string;
  /** Fits under a component on a phone. */
  readonly shortLabel: string;
  readonly role: string;
  readonly sendsTo: readonly PartKind[];
  /** Where a new one lands when it is added without choosing a place. */
  readonly home: Cell;
}

/** Everything that differs between kinds. */
export const KIND_INFO: Readonly<Record<PartKind, KindInfo>> = {
  client: {
    label: 'Client',
    shortLabel: 'Client',
    role: 'Browsers and phones. Every request starts here.',
    sendsTo: ['balancer', 'server', 'cache'],
    home: { col: 0, row: 2 },
  },
  balancer: {
    label: 'Load balancer',
    shortLabel: 'Balancer',
    role: 'Spreads requests over the servers behind it.',
    sendsTo: ['balancer', 'server'],
    home: { col: 2, row: 2 },
  },
  server: {
    label: 'Server',
    shortLabel: 'Server',
    role: 'Runs your code. Add more of them to handle more requests.',
    sendsTo: ['balancer', 'server', 'cache', 'queue', 'database'],
    home: { col: 4, row: 2 },
  },
  cache: {
    label: 'Cache',
    shortLabel: 'Cache',
    role: 'Keeps popular answers close, so fewer requests travel further.',
    sendsTo: ['balancer', 'server', 'database'],
    home: { col: 5, row: 1 },
  },
  queue: {
    label: 'Queue',
    shortLabel: 'Queue',
    role: 'Holds work until a server has time for it.',
    sendsTo: ['server'],
    home: { col: 5, row: 4 },
  },
  database: {
    label: 'Database',
    shortLabel: 'Database',
    role: 'Stores the data for good. Slower than a cache, but it never forgets.',
    sendsTo: [],
    home: { col: 7, row: 2 },
  },
};

/** Whether two cells are the same place. */
export function sameCell(a: Cell, b: Cell): boolean {
  return a.col === b.col && a.row === b.row;
}

/** Whether a cell lies on the grid. */
export function onGrid({ col, row }: Cell): boolean {
  return col >= 0 && col < GRID_COLS && row >= 0 && row < GRID_ROWS;
}

/** The component with this id, if there is one. */
export function partById(design: Design, id: string): Part | undefined {
  return design.parts.find((part) => part.id === id);
}

/** The component in a cell, if any. `except` is treated as if it weren't there. */
export function partAt(design: Design, cell: Cell, except?: string): Part | undefined {
  return design.parts.find((part) => part.id !== except && sameCell(part.cell, cell));
}

/** A component's name: numbered only while there are several of its kind. */
export function partName(design: Design, part: Part, short = false): string {
  const info = KIND_INFO[part.kind];
  const label = short ? info.shortLabel : info.label;
  const several = design.parts.some((other) => other.kind === part.kind && other.id !== part.id);
  return several ? `${label} ${part.serial}` : label;
}

/**
 * The free cell closest to `wanted`, or null on a full grid. Ties go to the
 * lower row, then the later column, so repeated adds stack up predictably.
 */
export function nearestFreeCell(design: Design, wanted: Cell, except?: string): Cell | null {
  let best: Cell | null = null;
  let bestDistance = Infinity;
  for (let row = GRID_ROWS - 1; row >= 0; row--) {
    for (let col = GRID_COLS - 1; col >= 0; col--) {
      const distance = Math.hypot(col - wanted.col, row - wanted.row);
      if (distance < bestDistance && !partAt(design, { col, row }, except)) {
        best = { col, row };
        bestDistance = distance;
      }
    }
  }
  return best;
}

/** Where a new component of `kind` goes when nobody picks a place: near its usual spot. */
export function homeCell(design: Design, kind: PartKind): Cell | null {
  const { col, row } = KIND_INFO[kind].home;
  // Several of a kind belong side by side, so try the whole column first.
  const column = Array.from({ length: GRID_ROWS }, (_, at) => ({ col, row: at }))
    .filter((cell) => !partAt(design, cell))
    .sort((a, b) => Math.abs(a.row - row) - Math.abs(b.row - row));
  return column[0] ?? nearestFreeCell(design, { col, row });
}

/** The next free cell from a component in one direction, or null at the edge. */
export function nextFreeCell(design: Design, id: string, step: Cell): Cell | null {
  const part = partById(design, id);
  if (!part || (step.col === 0 && step.row === 0)) return null;
  let cell = part.cell;
  do cell = { col: cell.col + step.col, row: cell.row + step.row };
  while (onGrid(cell) && partAt(design, cell));
  return onGrid(cell) ? cell : null;
}

/** Result of {@link addPart}: the new design and the id of what was added. */
export interface Added {
  readonly design: Design;
  readonly id: string;
}

/** Adds a component at (or next to) `cell`. Null when the design is full. */
export function addPart(design: Design, kind: PartKind, cell?: Cell): Added | null {
  if (design.parts.length >= MAX_PARTS) return null;
  const free = cell ? nearestFreeCell(design, cell) : homeCell(design, kind);
  if (!free) return null;
  const used = new Set(design.parts.filter((p) => p.kind === kind).map((p) => p.serial));
  let serial = 1;
  while (used.has(serial)) serial++;
  const part: Part = { id: `${kind}-${serial}`, kind, serial, cell: free };
  return { design: { ...design, parts: [...design.parts, part] }, id: part.id };
}

/** Moves a component to `cell`, or to the closest free cell if that one is taken. */
export function movePart(design: Design, id: string, cell: Cell): Design {
  const part = partById(design, id);
  const free = nearestFreeCell(design, cell, id);
  if (!part || !free || sameCell(part.cell, free)) return design;
  return {
    ...design,
    parts: design.parts.map((other) => (other.id === id ? { ...other, cell: free } : other)),
  };
}

/** Removes a component and every link that touches it. */
export function removePart(design: Design, id: string): Design {
  if (!partById(design, id)) return design;
  return {
    parts: design.parts.filter((part) => part.id !== id),
    links: design.links.filter((link) => link.from !== id && link.to !== id),
  };
}

/** Every component requests can get to from `start`, following the links. */
function reachableFrom(design: Design, start: string): Set<string> {
  const reached = new Set([start]);
  // A Set visits members added while it is being walked, so this is a full search.
  for (const id of reached) {
    for (const link of design.links) if (link.from === id) reached.add(link.to);
  }
  return reached;
}

/** Why `from` can't send requests to `to`, in words for the learner, or null if it can. */
export function linkProblem(design: Design, fromId: string, toId: string): string | null {
  const from = partById(design, fromId);
  const to = partById(design, toId);
  if (!from || !to) return 'That component is gone.';
  if (from.id === to.id) return 'A component can’t connect to itself.';
  if (design.links.some((link) => link.from === from.id && link.to === to.id)) {
    return 'These two are already connected.';
  }
  if (from.kind === 'database') return 'A database only answers. It never sends requests itself.';
  if (to.kind === 'client') return 'Requests start at a client, so nothing connects into one.';
  if (!KIND_INFO[from.kind].sendsTo.includes(to.kind)) {
    const names = KIND_INFO[from.kind].sendsTo.map((kind) => KIND_INFO[kind].label.toLowerCase());
    const last = names.pop() ?? '';
    const list = names.length > 0 ? `${names.join(', ')} or ${last}` : last;
    return `A ${KIND_INFO[from.kind].label.toLowerCase()} sends requests to a ${list}.`;
  }
  // Without loops every request comes to an end, which running traffic relies on.
  if (reachableFrom(design, to.id).has(from.id)) {
    return 'That would send requests around in a circle.';
  }
  return null;
}

/** Every component that `from` could be connected to right now. */
export function linkTargets(design: Design, from: string): readonly Part[] {
  return design.parts.filter((part) => linkProblem(design, from, part.id) === null);
}

/** Links two components. Returns the same design when {@link linkProblem} objects. */
export function addLink(design: Design, from: string, to: string): Design {
  if (linkProblem(design, from, to)) return design;
  return { ...design, links: [...design.links, { id: `${from}>${to}`, from, to }] };
}

/** Removes one link. */
export function removeLink(design: Design, id: string): Design {
  const links = design.links.filter((link) => link.id !== id);
  return links.length === design.links.length ? design : { ...design, links };
}

/** Puts a design together from kinds and `from>to` links. Ids count up per kind. Throws on a link that is refused. */
export function assemble(kinds: readonly PartKind[], links: readonly string[]): Design {
  let design = EMPTY_DESIGN;
  for (const kind of kinds) design = addPart(design, kind)?.design ?? design;
  for (const link of links) {
    const [from = '', to = ''] = link.split('>');
    const next = addLink(design, from, to);
    if (next === design) throw new Error(`Link refused: ${link}`);
    design = next;
  }
  return design;
}

/**
 * All components a client's requests can reach, each with the number of links
 * a request takes to get there by the shortest way. Clients are at 0.
 */
export function liveParts(design: Design): ReadonlyMap<string, number> {
  const steps = new Map<string, number>();
  for (const { id, kind } of design.parts) if (kind === 'client') steps.set(id, 0);
  // A Map visits entries added while it is being walked, nearest first.
  for (const [id, step] of steps) {
    for (const { from, to } of design.links) {
      if (from === id && !steps.has(to)) steps.set(to, step + 1);
    }
  }
  return steps;
}

/** What the design still lacks, in one sentence, or null when it is complete. */
export function designGap(design: Design): string | null {
  const { parts } = design;
  if (parts.length === 0) return 'The board is empty.';
  if (!parts.some((part) => part.kind === 'client')) {
    return 'Add a client. Every request starts at one.';
  }
  const live = liveParts(design);
  const asleep = parts.filter((part) => !live.has(part.id));
  const [first] = asleep;
  if (first && asleep.length === 1) return `No requests reach ${partName(design, first)} yet.`;
  if (first) return `No requests reach ${asleep.length} of the components yet.`;
  const idle = parts.find(
    (part) =>
      (part.kind === 'client' || part.kind === 'balancer' || part.kind === 'queue') &&
      !design.links.some((link) => link.from === part.id),
  );
  if (idle) return `${partName(design, idle)} has nowhere to send its requests yet.`;
  if (!parts.some((part) => part.kind === 'database')) {
    return 'Requests get through, but nothing stores the data yet.';
  }
  return null;
}

/** One sentence on how far along the design is, or what to do next. */
export function describeDesign(design: Design): string {
  return designGap(design) ?? 'Requests reach every component.';
}

/** "1 component" or "3 components"; the sim keeps out of the UI's word helpers. */
function components(count: number, what: string): string {
  return `${count} ${count === 1 ? 'component' : 'components'} ${what}`;
}

/** Ids in `a` that are not in `b`. */
function missingFrom<T extends { readonly id: string }>(
  a: readonly T[],
  b: readonly T[],
): readonly T[] {
  const kept = new Set(b.map(({ id }) => id));
  return a.filter(({ id }) => !kept.has(id));
}

/**
 * What changed between two designs, in one sentence. Undo and redo use it,
 * because "Undone." alone doesn't tell a screen reader user what came back.
 * A single edit gets its own words; a wholesale change (a cleared board, the
 * example coming back) is summed up in counts.
 */
export function describeEdit(before: Design, after: Design): string {
  const added = missingFrom(after.parts, before.parts);
  const removed = missingFrom(before.parts, after.parts);
  // A removed component takes its links with it, so name the component alone.
  const [onlyAdded] = added;
  if (onlyAdded && added.length === 1 && removed.length === 0) {
    return `${partName(after, onlyAdded)} added.`;
  }
  const [onlyRemoved] = removed;
  if (onlyRemoved && removed.length === 1 && added.length === 0) {
    return `${partName(before, onlyRemoved)} removed.`;
  }
  if (added.length > 0 && removed.length > 0) {
    return `${components(added.length, 'added')} and ${removed.length} removed.`;
  }
  if (added.length > 0) return `${components(added.length, 'added')}.`;
  if (removed.length > 0) return `${components(removed.length, 'removed')}.`;

  const moved = after.parts.find((part) => {
    const old = partById(before, part.id);
    return old && !sameCell(old.cell, part.cell);
  });
  if (moved) {
    const { col, row } = moved.cell;
    return `${partName(after, moved)} moved to column ${col + 1}, row ${row + 1}.`;
  }

  const name = (id: string) => {
    const part = partById(after, id) ?? partById(before, id);
    return part ? partName(after, part) : 'A component';
  };
  const [linked] = missingFrom(after.links, before.links);
  if (linked) return `${name(linked.from)} now sends requests to ${name(linked.to)}.`;
  const [unlinked] = missingFrom(before.links, after.links);
  if (unlinked) return `${name(unlinked.from)} no longer sends requests to ${name(unlinked.to)}.`;
  return 'Nothing changed.';
}

/** A small web app to start from: one client, two servers behind a balancer, one database. */
export const STARTER_DESIGN: Design = {
  parts: [
    { id: 'client-1', kind: 'client', serial: 1, cell: { col: 0, row: 2 } },
    { id: 'balancer-1', kind: 'balancer', serial: 1, cell: { col: 2, row: 2 } },
    { id: 'server-1', kind: 'server', serial: 1, cell: { col: 4, row: 1 } },
    { id: 'server-2', kind: 'server', serial: 2, cell: { col: 4, row: 3 } },
    { id: 'database-1', kind: 'database', serial: 1, cell: { col: 6, row: 2 } },
  ],
  links: [
    { id: 'client-1>balancer-1', from: 'client-1', to: 'balancer-1' },
    { id: 'balancer-1>server-1', from: 'balancer-1', to: 'server-1' },
    { id: 'balancer-1>server-2', from: 'balancer-1', to: 'server-2' },
    { id: 'server-1>database-1', from: 'server-1', to: 'database-1' },
    { id: 'server-2>database-1', from: 'server-2', to: 'database-1' },
  ],
};

/** The parts of an unknown value that could be a component's fields. */
function readPart(raw: unknown): Pick<Part, 'id' | 'kind' | 'cell'> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, kind, cell } = raw as Record<string, unknown>;
  const known = PART_KINDS.find((name) => name === kind);
  if (typeof id !== 'string' || !known || typeof cell !== 'object' || cell === null) return null;
  const { col, row } = cell as Record<string, unknown>;
  if (!Number.isInteger(col) || !Number.isInteger(row)) return null;
  return { id, kind: known, cell: { col: col as number, row: row as number } };
}

/**
 * Rebuilds a design from stored JSON, or null if there is nothing usable.
 * Everything goes through the same edits a learner makes, so an old or
 * hand-edited save can never produce a design that breaks the rules.
 */
export function parseDesign(text: string | null): Design | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const { parts, links } = raw as Record<string, unknown>;
  if (!Array.isArray(parts) || !Array.isArray(links)) return null;

  let design = EMPTY_DESIGN;
  for (const entry of parts) {
    const part = readPart(entry);
    const serial = Number(part?.id.slice(part.kind.length + 1));
    if (!part || !Number.isInteger(serial) || serial < 1 || !onGrid(part.cell)) continue;
    const id = `${part.kind}-${serial}`;
    if (design.parts.length >= MAX_PARTS || partById(design, id) || partAt(design, part.cell)) {
      continue;
    }
    design = { ...design, parts: [...design.parts, { ...part, id, serial }] };
  }
  for (const entry of links) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { from, to } = entry as Record<string, unknown>;
    if (typeof from === 'string' && typeof to === 'string') design = addLink(design, from, to);
  }
  return design;
}
