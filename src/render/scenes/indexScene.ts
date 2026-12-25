/**
 * Drawing for the database indexes lesson. The index on top, the table under
 * it, and the race between them along the bottom. Laid out in a fixed
 * 400 x 310 design space and scaled to fit, like the other scenes.
 *
 * Every row is a bar, as tall as its value. The table keeps rows in the
 * order they arrived, so it is a jagged skyline; the leaves of the index
 * hold the same values sorted, so they climb from left to right like a
 * staircase. Signposts above the leaves are bars too, and a thin line across
 * each page a lookup visits shows the value being looked for, so "go left of
 * the first taller bar" can be seen rather than read.
 *
 * Bars and pages are tracked by identity and eased to where they belong.
 * When a page splits, its right half slides out of it and the signpost rises
 * from the leaf to the page above; rebuilding the index reflows every bar.
 */
import {
  clamp01,
  easeToward,
  fitScene,
  lerp,
  settleEase,
  type Curve,
  type Point,
} from '../geometry';
import { drawTravelling } from '../packet';
import type { RenderPalette } from '../palette';
import {
  MAX_KEY,
  MAX_ROWS,
  ROWS_PER_PAGE,
  type IndexPage,
  type Race,
  type ReadStep,
  type TableSnapshot,
} from '../../sim/models/indexedTable';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const INDEX_SCENE_WIDTH = 400;
export const INDEX_SCENE_HEIGHT = 310;

const LEFT = 16;
const RIGHT = INDEX_SCENE_WIDTH - LEFT;
const SPAN = RIGHT - LEFT;

/** Leaves: as wide as their keys need, squeezed together only when there are many. */
const LEAF = { top: 146, height: 32, gap: 4, pad: 2.5, maxPitch: 6.5 };
/** Pages above the leaves. */
const SIGN = { height: 22, pad: 4, pitch: 5.5 };
/** Top of the root page by how many levels there are; taller trees start higher. */
const ROOT_TOP: Record<number, number> = { 1: LEAF.top, 2: 86, 3: 62 };
const TALLEST_ROOT_TOP = 46;

/** The table's pages, with a slot for each page the table can ever have. */
const TABLE = { top: 206, height: 30, pitch: 4.4, gap: 2.6 };
const TABLE_SLOT = (SPAN + TABLE.gap) / (MAX_ROWS / ROWS_PER_PAGE);
const PAGE_WIDTH = TABLE_SLOT - TABLE.gap;

/** The query sits between the index and the table, since both are after it. */
const TITLE_Y = 196;
const INDEX_CAPTION_Y = 192;
const TABLE_CAPTION_Y = 249;

/** The race: one pip per page read, on two lanes. */
const LANE = { indexY: 271, scanY: 292, left: 74, right: 328, height: 9, maxPitch: 12 };

/** Space kept free above the shortest possible bar and the tallest. */
const BAR_MIN = 3;
const BAR_HEADROOM = 5;
const BAR_SHARE = 0.64;
/** How far above the root a lookup starts. */
const ENTRY_RISE = 16;
/** How high a hop between neighbouring pages arcs. */
const HOP_RISE = 14;

const MOVE_EASE_MS = 170;
const FADE_EASE_MS = 200;
/** A new row keeps its color a while, so it can be found after it lands. */
const FRESH_EASE_MS = 900;

const TITLE_FONT = '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif';
const LABEL_FONT = '500 11px "Figtree Variable", system-ui, sans-serif';
const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';

/** A page or bar that eases toward its place. Levels run from 0 to 1. */
interface Glide {
  x: number;
  y: number;
  life: number;
}
interface PageVisual extends Glide {
  width: number;
  /** Read by the current query. */
  read: number;
  /** On the way of a row being added. */
  adding: number;
  /** Too full, about to split. */
  full: number;
}
interface BarVisual extends Glide {
  /** Found by the current query. */
  hit: number;
  /** Just added. */
  fresh: number;
}

/** Where a page of the index belongs, and its bars. */
interface PagePlace {
  page: IndexPage;
  leaf: boolean;
  x: number;
  y: number;
  width: number;
  pitch: number;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface IndexVisuals {
  pages: Map<number, PageVisual>;
  leafBars: Map<number, BarVisual>;
  signposts: Map<number, BarVisual>;
  tableBars: Map<number, BarVisual>;
  /** How brightly the scan and the index have lit each table page. */
  tablePages: { life: number; scanned: number; fetched: number }[];
  lanePitch: number;
  /** The race on the lanes, or the one fading out after it was replaced. */
  lanes: { race: Race; reads: number; opacity: number } | null;
  /** The last layout and the tree it was made for. */
  placed: { levels: TableSnapshot['levels']; places: PagePlace[] } | null;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createIndexVisuals(): IndexVisuals {
  return {
    pages: new Map(),
    leafBars: new Map(),
    signposts: new Map(),
    tableBars: new Map(),
    tablePages: [],
    lanePitch: LANE.maxPitch,
    lanes: null,
    placed: null,
    first: true,
  };
}

/** Works out where every page of the index goes, parents centered over their children. */
export function layoutIndex(levels: TableSnapshot['levels']): PagePlace[] {
  const leaves = levels.at(-1) ?? [];
  const keys = leaves.reduce((sum, leaf) => sum + leaf.keys.length, 0);
  const spare = SPAN - (leaves.length - 1) * LEAF.gap - leaves.length * LEAF.pad * 2;
  const pitch = Math.min(LEAF.maxPitch, spare / Math.max(keys, 1));
  const widthOf = (leaf: IndexPage) => leaf.keys.length * pitch + LEAF.pad * 2;
  const total =
    leaves.reduce((sum, leaf) => sum + widthOf(leaf), 0) + (leaves.length - 1) * LEAF.gap;

  const centers = new Map<number, number>();
  const places: PagePlace[] = [];
  let x = LEFT + (SPAN - total) / 2;
  for (const leaf of leaves) {
    const width = widthOf(leaf);
    centers.set(leaf.id, x + width / 2);
    places.push({ page: leaf, leaf: true, x: x + width / 2, y: LEAF.top, width, pitch });
    x += width + LEAF.gap;
  }

  const rootTop = ROOT_TOP[levels.length] ?? TALLEST_ROOT_TOP;
  for (let level = levels.length - 2; level >= 0; level -= 1) {
    const y = lerp(rootTop, LEAF.top, level / (levels.length - 1));
    for (const page of levels[level] ?? []) {
      const first = centers.get(page.children[0] as number) ?? 0;
      const last = centers.get(page.children.at(-1) as number) ?? 0;
      const center = (first + last) / 2;
      centers.set(page.id, center);
      const width = page.keys.length * SIGN.pitch + SIGN.pad * 2;
      places.push({ page, leaf: false, x: center, y, width, pitch: SIGN.pitch });
    }
  }
  return places;
}

/** Height of the bar for `key` on a page `pageHeight` tall. */
const barHeight = (key: number, pageHeight: number) =>
  BAR_MIN + (key / MAX_KEY) * (pageHeight - BAR_HEADROOM - BAR_MIN);

const heightOf = (place: PagePlace) => (place.leaf ? LEAF.height : SIGN.height);

/** Center of bar `index` of `count` on a page centered on `center`. */
const barX = (center: number, index: number, count: number, pitch: number) =>
  center + (index - (count - 1) / 2) * pitch;

const tablePageX = (page: number) => LEFT + page * TABLE_SLOT + PAGE_WIDTH / 2;

/** Steps of a side that are finished after `reads` reads. */
const doneSteps = (steps: readonly ReadStep[], reads: number) =>
  steps.slice(0, Math.floor(reads + 1e-9));

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateIndexVisuals(
  visuals: IndexVisuals,
  snapshot: TableSnapshot,
  frameMs: number,
): void {
  const { levels, race, insert, readsElapsed, pages } = snapshot;
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  const fade = (from: number, to: number) => easeToward(from, to, ms, FADE_EASE_MS);
  const move = (from: number, to: number) => easeToward(from, to, ms, MOVE_EASE_MS);

  if (visuals.placed?.levels !== levels) visuals.placed = { levels, places: layoutIndex(levels) };
  const { places } = visuals.placed;

  const indexDone = race ? doneSteps(race.index, readsElapsed) : [];
  const readNodes = new Set<number>();
  const fetched = new Set<number>();
  for (const step of indexDone) {
    if (step.kind === 'index') readNodes.add(step.node);
    else fetched.add(step.page);
  }
  const scanned = race ? doneSteps(race.scan, readsElapsed).length : 0;
  const wanted = new Set(race?.matches);

  const glideBar = (
    bars: Map<number, BarVisual>,
    key: number,
    target: Point,
    start: Point,
    hit: boolean,
  ) => {
    let bar = bars.get(key);
    if (!bar) {
      const fresh = insert?.key === key ? 1 : 0;
      bar = { ...start, life: 0, hit: 0, fresh };
      bars.set(key, bar);
    }
    bar.x = move(bar.x, target.x);
    bar.y = move(bar.y, target.y);
    bar.life = fade(bar.life, 1);
    bar.hit = fade(bar.hit, hit ? 1 : 0);
    if (insert?.key !== key) bar.fresh = easeToward(bar.fresh, 0, ms, FRESH_EASE_MS);
  };

  const seenPages = new Set<number>();
  const seenSigns = new Set<number>();
  // Leaves come first, so a new signpost can start from the leaf bar it is a copy of.
  for (const place of places) {
    const { page, leaf, x, y, width, pitch } = place;
    const bottom = y + heightOf(place) - 2.5;
    const bars = leaf ? visuals.leafBars : visuals.signposts;
    let startX = 0;
    page.keys.forEach((key, index) => {
      const target = { x: barX(x, index, page.keys.length, pitch), y: bottom };
      const origin = leaf ? target : (visuals.leafBars.get(key) ?? target);
      glideBar(bars, key, target, origin, leaf && wanted.has(key) && readNodes.has(page.id));
      if (!leaf) seenSigns.add(key);
      startX += (bars.get(key)?.x ?? x) / page.keys.length;
    });

    seenPages.add(page.id);
    let seen = visuals.pages.get(page.id);
    if (!seen) {
      // A new page opens around its bars, wherever those are coming from.
      seen = { x: startX, y, width: width * 0.6, life: 0, read: 0, adding: 0, full: 0 };
      visuals.pages.set(page.id, seen);
    }
    seen.x = move(seen.x, x);
    seen.y = move(seen.y, y);
    seen.width = move(seen.width, width);
    seen.life = fade(seen.life, 1);
    seen.read = fade(seen.read, readNodes.has(page.id) ? 1 : 0);
    seen.adding = fade(seen.adding, insert?.path.includes(page.id) ? 1 : 0);
    seen.full = fade(seen.full, insert?.splitting === page.id ? 1 : 0);
  }
  for (const [id, page] of visuals.pages) {
    if (seenPages.has(id)) continue;
    page.life = fade(page.life, 0);
    if (page.life < 0.02) visuals.pages.delete(id);
  }
  for (const [key, bar] of visuals.signposts) {
    if (seenSigns.has(key)) continue;
    bar.life = fade(bar.life, 0);
    if (bar.life < 0.02) visuals.signposts.delete(key);
  }

  const tableKeys = new Set<number>();
  pages.forEach((keys, page) => {
    const at = (visuals.tablePages[page] ??= { life: 0, scanned: 0, fetched: 0 });
    at.life = fade(at.life, 1);
    at.scanned = fade(at.scanned, page < scanned ? 1 : 0);
    at.fetched = fade(at.fetched, fetched.has(page) ? 1 : 0);
    keys.forEach((key, row) => {
      const x = barX(tablePageX(page), row, ROWS_PER_PAGE, TABLE.pitch);
      const target = { x, y: TABLE.top + TABLE.height - 2.5 };
      tableKeys.add(key);
      const found = wanted.has(key) && (page < scanned || fetched.has(page));
      glideBar(visuals.tableBars, key, target, target, found);
    });
  });
  // A reset takes rows away; they go at once, with the rest of the old run.
  visuals.tablePages.length = pages.length;
  for (const key of visuals.tableBars.keys()) {
    if (tableKeys.has(key)) continue;
    visuals.tableBars.delete(key);
    visuals.leafBars.delete(key);
  }

  updateLanes(visuals, race, readsElapsed, fade);
  visuals.first = false;
}

function updateLanes(
  visuals: IndexVisuals,
  race: Race | null,
  reads: number,
  fade: (from: number, to: number) => number,
): void {
  const { lanes } = visuals;
  if (lanes && lanes.race.id !== race?.id) {
    lanes.opacity = fade(lanes.opacity, 0);
    if (lanes.opacity > 0.05) return;
    visuals.lanes = null;
  }
  if (!race) return;
  const longest = Math.max(race.scan.length, race.index.length);
  const pitch = Math.min(LANE.maxPitch, (LANE.right - LANE.left) / longest);
  if (visuals.lanes) visuals.lanes.reads = reads;
  else {
    // The lanes are empty right now, so the scale can change unseen.
    visuals.lanePitch = pitch;
    visuals.lanes = { race, reads, opacity: 1 };
  }
}

/** Everything one frame needs. */
export interface IndexFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: TableSnapshot;
  current: TableSnapshot;
  alpha: number;
  visuals: IndexVisuals;
  palette: RenderPalette;
  /** Travelling lookups and the scan's sweep; off for reduced motion. */
  animate: boolean;
}

/** Page reads so far, blended between two ticks of the same race. */
function blendReads({ previous, current, alpha }: IndexFrame): number {
  if (previous.race?.id !== current.race?.id) return current.readsElapsed;
  return lerp(previous.readsElapsed, current.readsElapsed, alpha);
}

/** Paints one frame of the index scene. */
export function drawIndexScene(frame: IndexFrame): void {
  const { ctx, width, height, animate } = frame;
  const fit = fitScene(width, height, INDEX_SCENE_WIDTH, INDEX_SCENE_HEIGHT);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  const reads = blendReads(frame);

  drawBranches(frame);
  drawIndexPages(frame);
  drawTable(frame);
  if (animate) {
    drawSweep(frame, reads);
    drawLookup(frame, reads);
    drawArrival(frame);
  }
  drawTitle(frame);
  drawCaptions(frame);
  drawLanes(frame);
  ctx.restore();
}

/** The curve from a page down to one of its children. */
function branch(from: Point, to: Point): Curve {
  const midY = (from.y + to.y) / 2;
  return [from, { x: from.x, y: midY }, { x: to.x, y: midY }, to];
}

/** A hop between two pages: straight down a branch, or over the pages in between. */
function hop(from: Point, to: Point): Curve {
  if (Math.abs(from.y - to.y) > HOP_RISE) return branch(from, to);
  const top = Math.min(from.y, to.y) - HOP_RISE;
  return [from, { x: from.x, y: top }, { x: to.x, y: top }, to];
}

/** Strokes in the line color first, then in each color that applies, as strong as it does. */
function strokeLevels(
  ctx: CanvasRenderingContext2D,
  base: string,
  baseOpacity: number,
  levels: readonly (readonly [color: string, strength: number])[],
): void {
  ctx.strokeStyle = base;
  ctx.globalAlpha = baseOpacity;
  ctx.stroke();
  for (const [color, strength] of levels) {
    if (strength < 0.02) continue;
    ctx.strokeStyle = color;
    ctx.globalAlpha = strength;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawBranches({ ctx, visuals, palette }: IndexFrame): void {
  ctx.lineWidth = 1.1;
  for (const { page, leaf } of visuals.placed?.places ?? []) {
    const parent = visuals.pages.get(page.id);
    if (leaf || !parent) continue;
    page.children.forEach((id, index) => {
      const child = visuals.pages.get(id);
      if (!child) return;
      // Branches leave from the gap between the two signposts they run between.
      const x = barX(parent.x, index - 0.5, page.keys.length, SIGN.pitch);
      const [p0, p1, p2, p3] = branch({ x, y: parent.y + SIGN.height }, child);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
      const life = Math.min(parent.life, child.life);
      strokeLevels(ctx, palette.line, life * 0.8, [
        [palette.served, Math.min(parent.read, child.read) * 0.9],
        [palette.balancer, Math.min(parent.adding, child.adding) * 0.9],
      ]);
    });
  }
}

/** One bar, tinted on top of its resting color when it was found or has just been added. */
function drawBar(
  ctx: CanvasRenderingContext2D,
  bar: BarVisual,
  height: number,
  width: number,
  color: string,
  restOpacity: number,
  palette: RenderPalette,
): void {
  const grown = height * settleEase(bar.life);
  ctx.beginPath();
  ctx.roundRect(bar.x - width / 2, bar.y - grown, width, grown, Math.min(width / 2, 1.4));
  for (const [tint, strength] of [
    [color, restOpacity * bar.life],
    [palette.balancer, bar.fresh],
    [palette.warm, bar.hit],
  ] as const) {
    if (strength < 0.02) continue;
    ctx.fillStyle = tint;
    ctx.globalAlpha = strength;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawIndexPages({ ctx, visuals, palette, current }: IndexFrame): void {
  const placed = new Map(visuals.placed?.places.map((place) => [place.page.id, place]));
  for (const [id, page] of visuals.pages) {
    const place = placed.get(id);
    const leaf = place?.leaf ?? page.y > LEAF.top - 1;
    const height = leaf ? LEAF.height : SIGN.height;
    // A page about to split swells a little, as if it can't hold what it has.
    const swell = page.full * 2.5;
    ctx.beginPath();
    ctx.roundRect(
      page.x - page.width / 2 - swell,
      page.y - swell,
      page.width + swell * 2,
      height + swell * 2,
      4 + swell,
    );
    ctx.fillStyle = palette.raised;
    ctx.globalAlpha = 0.85 * page.life;
    ctx.fill();
    ctx.lineWidth = 1 + page.full * 0.8;
    strokeLevels(ctx, palette.line, page.life, [
      [palette.served, page.read],
      [palette.balancer, Math.max(page.adding * 0.8, page.full)],
    ]);
    if (!place) continue;

    const bars = leaf ? visuals.leafBars : visuals.signposts;
    for (const key of place.page.keys) {
      const bar = bars.get(key);
      if (!bar) continue;
      const color = leaf ? palette.served : palette.mist;
      const tall = barHeight(key, height);
      drawBar(ctx, bar, tall, place.pitch * BAR_SHARE, color, leaf ? 0.7 : 0.75, palette);
    }
    if (!leaf && current.race && page.read > 0.02) {
      const y = page.y + height - 2.5 - barHeight(current.race.low, height);
      ctx.strokeStyle = palette.warm;
      ctx.globalAlpha = page.read;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(page.x - page.width / 2 + 1.5, y);
      ctx.lineTo(page.x + page.width / 2 - 1.5, y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

function drawTable({ ctx, visuals, palette, current }: IndexFrame): void {
  current.pages.forEach((keys, index) => {
    const page = visuals.tablePages[index];
    if (!page) return;
    ctx.beginPath();
    ctx.roundRect(tablePageX(index) - PAGE_WIDTH / 2, TABLE.top, PAGE_WIDTH, TABLE.height, 4);
    ctx.fillStyle = palette.raised;
    ctx.globalAlpha = 0.85 * page.life;
    ctx.fill();
    ctx.lineWidth = 1;
    strokeLevels(ctx, palette.line, page.life, [
      [palette.request, page.scanned * 0.7],
      [palette.served, page.fetched],
    ]);
    for (const key of keys) {
      const bar = visuals.tableBars.get(key);
      if (!bar) continue;
      const tall = barHeight(key, TABLE.height);
      drawBar(ctx, bar, tall, TABLE.pitch * BAR_SHARE, palette.request, 0.65, palette);
    }
  });
}

/** The full scan: a soft window that slides over the table, page by page. */
function drawSweep({ ctx, current, palette }: IndexFrame, reads: number): void {
  const { race } = current;
  if (!race || reads >= race.scan.length) return;
  const at = Math.floor(reads);
  const x = tablePageX(at + settleEase(reads - at) - 1);
  // Fades in and out at the ends rather than starting beside the table.
  const strength = clamp01(reads * 2) * clamp01((race.scan.length - reads) * 2);
  ctx.beginPath();
  ctx.roundRect(x - PAGE_WIDTH / 2 - 2, TABLE.top - 3, PAGE_WIDTH + 4, TABLE.height + 6, 6);
  ctx.fillStyle = palette.request;
  ctx.globalAlpha = 0.22 * strength;
  ctx.fill();
  ctx.strokeStyle = palette.request;
  ctx.globalAlpha = strength;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Where a lookup stops on an index page. */
function pageStop(visuals: IndexVisuals, id: number): Point {
  const page = visuals.pages.get(id);
  return page ? { x: page.x, y: page.y } : { x: LEFT + SPAN / 2, y: LEAF.top };
}

/** The index lookup: a dot that drops through the tree, then out to the table for each row. */
function drawLookup({ ctx, current, visuals, palette }: IndexFrame, reads: number): void {
  const { race } = current;
  const at = Math.floor(reads);
  const step = race?.index[at];
  if (!race || !step) return;
  const stop = (to: ReadStep) =>
    to.kind === 'index' ? pageStop(visuals, to.node) : { x: tablePageX(to.page), y: TABLE.top };
  const to = stop(step);
  const before = race.index[at - 1];
  const from = before ? stop(before) : { x: to.x, y: to.y - ENTRY_RISE };
  drawTravelling(ctx, hop(from, to), reads - at, palette.served, 0.9);
}

/** A new row's key on its way down to its leaf. */
function drawArrival({ ctx, previous, current, alpha, visuals, palette }: IndexFrame): void {
  const { insert } = current;
  if (insert?.stage !== 'descend') return;
  const before = previous.insert?.key === insert.key ? previous.insert.progress : 0;
  const along = lerp(before, insert.progress, alpha) * insert.path.length;
  const at = Math.min(Math.floor(along), insert.path.length - 1);
  const to = pageStop(visuals, insert.path[at] as number);
  const from =
    at > 0 ? pageStop(visuals, insert.path[at - 1] as number) : { x: to.x, y: to.y - ENTRY_RISE };
  drawTravelling(ctx, hop(from, to), along - at, palette.balancer, 0.9);
}

/** What is going on, in the words of a query. */
function indexTitle({ race, insert }: TableSnapshot): string {
  if (insert) return insert.splitting === null ? `add price ${insert.key}` : 'page full, split it';
  if (!race) return '';
  return race.low === race.high ? `price = ${race.low}` : `price ${race.low} to ${race.high}`;
}

function drawTitle({ ctx, current, palette }: IndexFrame): void {
  ctx.textAlign = 'right';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = current.insert ? palette.balancer : palette.ink;
  ctx.fillText(indexTitle(current), RIGHT, TITLE_Y);
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function drawCaptions({ ctx, current, palette }: IndexFrame): void {
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.textAlign = 'left';
  const holds = current.covering ? ', holding whole rows' : '';
  ctx.fillText(
    `index, sorted: ${plural(current.levels.length, 'level')}${holds}`,
    LEFT,
    INDEX_CAPTION_Y,
  );
  ctx.fillText(
    `table, as rows arrived: ${plural(current.pages.length, 'page')}`,
    LEFT,
    TABLE_CAPTION_Y,
  );
}

function drawLanes({ ctx, visuals, palette }: IndexFrame): void {
  const { lanes, lanePitch } = visuals;
  for (const [label, y, side] of [
    ['index', LANE.indexY, 'index'],
    ['full scan', LANE.scanY, 'scan'],
  ] as const) {
    ctx.font = readableFont(ctx, LABEL_FONT);
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.ink;
    ctx.fillText(label, LEFT, y + 4);
    ctx.strokeStyle = palette.line;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(LANE.left, y);
    ctx.lineTo(LANE.right, y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (!lanes) continue;

    const steps = lanes.race[side];
    const rival = lanes.race[side === 'scan' ? 'index' : 'scan'];
    steps.forEach((step, index) => {
      const grown = settleEase(lanes.reads - index);
      if (grown <= 0) return;
      // Fetching a row is what the index pays extra for, so those pips stand out.
      const fetching = side === 'index' && step.kind === 'table';
      const color = side === 'scan' ? palette.request : fetching ? palette.warm : palette.served;
      const height = LANE.height * grown;
      ctx.fillStyle = color;
      ctx.globalAlpha = lanes.opacity * grown;
      ctx.beginPath();
      const width = lanePitch * 0.74;
      ctx.roundRect(LANE.left + index * lanePitch, y - height / 2, width, height, width / 3);
      ctx.fill();
    });
    const count = Math.min(Math.floor(lanes.reads + 1e-9), steps.length);
    const won = count === steps.length && steps.length < rival.length;
    ctx.globalAlpha = lanes.opacity;
    ctx.textAlign = 'right';
    ctx.fillStyle = won ? (side === 'scan' ? palette.request : palette.served) : palette.mist;
    ctx.fillText(plural(count, 'read'), RIGHT, y + 4);
    ctx.globalAlpha = 1;
  }
}
