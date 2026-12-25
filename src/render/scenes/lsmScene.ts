/**
 * Drawing for the LSM trees lesson. Laid out in a fixed 400 x 310 design
 * space and scaled to fit, like the other scenes.
 *
 * The store is drawn as layers of sediment: memory at the surface, then the
 * tables on disk, newest on top and older ones deeper down. Every key has a
 * column of its own that runs through all the layers. That makes the hard
 * parts visible without words: a lookup is a shaft sunk down one column, and
 * its cost is how deep it has to go; a merge lets bars drop straight down
 * into one layer, where two copies of a key land on the same spot and only
 * the newest stays.
 *
 * Bars belong to a table and a key. Memory already carries the id its table
 * will have on disk, so a flush is just the whole row gliding down.
 */
import { clamp01, easeToward, fitScene, lerp, settleEase, travelEase } from '../geometry';
import { PACKET_RADIUS } from '../packet';
import type { RenderPalette } from '../palette';
import {
  KEY_COUNT,
  KEY_STEP,
  MEMORY_KEYS,
  type LookupStep,
  type LookupView,
  type LsmSnapshot,
} from '../../sim/models/lsmTree';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const LSM_SCENE_WIDTH = 400;
export const LSM_SCENE_HEIGHT = 310;

const LEFT = 14;
const RIGHT = LSM_SCENE_WIDTH - LEFT;
/** The columns, one for each key. Labels sit to the right of them. */
const COLUMNS = { left: LEFT, right: 322 };
const COLUMN_PITCH = (COLUMNS.right - COLUMNS.left - 8) / KEY_COUNT;
const BAR_WIDTH = COLUMN_PITCH * 0.66;
const GUTTER_X = COLUMNS.right + 7;

const MEMORY = { top: 72, height: 30 };
/** The log, beside memory: the same values in the order they came. */
const LOG = { left: 330, right: RIGHT, pitch: 4.6 };
/** The line between what a crash wipes and what it doesn't. */
const SURFACE_Y = 109;
/** Room for the tables. Layers get thinner as more of them pile up. */
const DISK = { top: 124, bottom: 276, maxPitch: 31, gap: 3 };
const CAPTION_RISE = 5;

/** The latest lookup: a pip for each table it came to. */
const LANE = { y: 295, left: 112, right: 322, height: 9, maxPitch: 14 };

/** How far above its place a new value starts to fall. */
const DROP_RISE = 26;
const BAR_MIN = 2.5;
/** Space above the tallest bar; thin layers can't spare as much. */
const BAR_HEADROOM = { most: 4, share: 0.22 };

const MOVE_EASE_MS = 190;
const FADE_EASE_MS = 190;
/** Bars cool from the color of memory to the color of disk after a flush. */
const SETTLE_EASE_MS = 600;

const LABEL_FONT = '500 11px "Figtree Variable", system-ui, sans-serif';
const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const TITLE_FONT = '600 12px "Bricolage Grotesque Variable", system-ui, sans-serif';

/** One value in one layer. Levels run from 0 to 1. */
interface BarVisual {
  y: number;
  /** Height of the layer it is drawn for, so it resizes as it moves between layers. */
  room: number;
  life: number;
  /** 0 while in memory, 1 once on disk. */
  settled: number;
  /** A newer copy of the key exists higher up. */
  stale: number;
  /** Found by the current lookup. */
  hit: number;
}

/** Memory or a table, easing toward its place. */
interface LayerVisual {
  y: number;
  height: number;
  life: number;
  /** Read, or passed over, by the current lookup. */
  read: number;
  skipped: number;
  bars: Map<number, BarVisual>;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface LsmVisuals {
  layers: Map<number, LayerVisual>;
  log: { key: number; x: number; life: number }[];
  /** The lookup in the shaft and on the lane, or the one fading out after it. */
  lookup: { view: LookupView; opacity: number } | null;
  /** How dark memory is after a crash, and how hard writes are being held up. */
  down: number;
  stalled: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createLsmVisuals(): LsmVisuals {
  return { layers: new Map(), log: [], lookup: null, down: 0, stalled: 0, first: true };
}

/** Center of a key's column. Keys nobody has fall between two columns. */
const columnX = (key: number) => COLUMNS.left + 4 + (key / KEY_STEP - 0.5) * COLUMN_PITCH;

const barHeight = (key: number, room: number) =>
  BAR_MIN +
  (key / (KEY_COUNT * KEY_STEP)) *
    (room - Math.min(BAR_HEADROOM.most, room * BAR_HEADROOM.share) - BAR_MIN);

/** A layer that should be on screen, and the bars it should hold. */
interface LayerPlace {
  id: number;
  y: number;
  height: number;
  onDisk: boolean;
  keys: readonly number[];
}

/**
 * Where every layer goes, from memory down. While a merge runs its result
 * gets a layer right under the tables it is made from.
 */
export function layoutLayers(snapshot: LsmSnapshot): LayerPlace[] {
  const { tables, merge, memory, memoryId } = snapshot;
  const disk: { id: number; keys: readonly number[] }[] = tables.slice();
  if (merge) {
    const firstInput = tables.findIndex((table) => merge.inputs.includes(table.id));
    disk.splice(firstInput + merge.inputs.length, 0, merge.output);
  }
  const pitch = Math.min(DISK.maxPitch, (DISK.bottom - DISK.top) / Math.max(disk.length, 1));
  return [
    { id: memoryId, y: MEMORY.top, height: MEMORY.height, onDisk: false, keys: memory },
    ...disk.map(({ id, keys }, index) => ({
      id,
      keys,
      y: DISK.top + index * pitch,
      height: pitch - DISK.gap,
      onDisk: true,
    })),
  ];
}

/** Highest key the merge has written so far. */
const mergedUpTo = ({ merge }: LsmSnapshot) =>
  merge ? merge.progress * (KEY_COUNT + 1) * KEY_STEP : 0;

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateLsmVisuals(
  visuals: LsmVisuals,
  snapshot: LsmSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  const fade = (from: number, to: number) => easeToward(from, to, ms, FADE_EASE_MS);
  const move = (from: number, to: number) => easeToward(from, to, ms, MOVE_EASE_MS);

  const { merge, lookup } = snapshot;
  const places = layoutLayers(snapshot);
  const merged = mergedUpTo(snapshot);
  const output = merge && places.find((place) => place.id === merge.output.id);
  const passed = new Map<number, LookupStep>();
  lookup?.steps
    .slice(0, Math.floor(lookup.stepsElapsed + 1e-9))
    .forEach((step) => passed.set(step.table, step));

  /** Keys seen in a higher layer, so any copy further down is out of date. */
  const seen = new Set<number>();
  for (const place of places) {
    const building = place === output;
    const merging = merge?.inputs.includes(place.id) ?? false;
    let layer = visuals.layers.get(place.id);
    if (!layer) {
      layer = { y: place.y, height: place.height, life: 0, read: 0, skipped: 0, bars: new Map() };
      visuals.layers.set(place.id, layer);
    }
    layer.y = move(layer.y, place.y);
    layer.height = move(layer.height, place.height);
    layer.life = fade(layer.life, 1);
    const step = passed.get(place.id);
    layer.read = fade(layer.read, step && step.kind !== 'skip' ? 1 : 0);
    layer.skipped = fade(layer.skipped, step?.kind === 'skip' ? 1 : 0);

    const present = new Set(building ? place.keys.filter((key) => key <= merged) : place.keys);
    for (const key of present) {
      // Values the merge has taken out leave this layer for the one below it.
      const taken = merging && key <= merged;
      const floor = (taken && output ? output.y + output.height : place.y + place.height) - 1.5;
      const room = taken && output ? output.height : place.height;
      let bar = layer.bars.get(key);
      if (!bar) {
        const rise = place.onDisk ? 0 : DROP_RISE;
        bar = {
          y: floor - rise,
          room,
          life: 0,
          settled: place.onDisk ? 1 : 0,
          stale: 0,
          hit: 0,
        };
        layer.bars.set(key, bar);
      }
      bar.y = move(bar.y, floor);
      bar.room = move(bar.room, room);
      bar.life = fade(bar.life, taken ? 0 : 1);
      bar.settled = easeToward(bar.settled, place.onDisk ? 1 : 0, ms, SETTLE_EASE_MS);
      bar.stale = fade(bar.stale, !building && seen.has(key) ? 1 : 0);
      bar.hit = fade(bar.hit, step?.found && lookup?.key === key ? 1 : 0);
    }
    if (!building) for (const key of present) seen.add(key);
    for (const [key, bar] of layer.bars) {
      if (present.has(key)) continue;
      bar.life = fade(bar.life, 0);
      if (bar.life < 0.02) layer.bars.delete(key);
    }
  }
  const placed = new Set(places.map((place) => place.id));
  for (const [id, layer] of visuals.layers) {
    if (placed.has(id)) continue;
    layer.life = fade(layer.life, 0);
    for (const bar of layer.bars.values()) bar.life = fade(bar.life, 0);
    if (layer.life < 0.02) visuals.layers.delete(id);
  }

  updateLog(visuals, snapshot, fade, move);
  updateLookup(visuals, lookup, fade);
  visuals.down = fade(visuals.down, snapshot.outage?.stage === 'down' ? 1 : 0);
  visuals.stalled = fade(visuals.stalled, snapshot.stalled ? 1 : 0);
  visuals.first = false;
}

type Ease = (from: number, to: number) => number;

/** Log entries are tracked by position: it only ever grows or starts over. */
function updateLog(visuals: LsmVisuals, { log }: LsmSnapshot, fade: Ease, move: Ease): void {
  const pitch = Math.min(LOG.pitch, (LOG.right - LOG.left - 6) / Math.max(log.length, 1));
  log.forEach((key, index) => {
    const x = LOG.left + 3 + (index + 0.5) * pitch;
    let entry = visuals.log[index];
    if (!entry || entry.key !== key) {
      entry = { key, x, life: 0 };
      visuals.log[index] = entry;
    }
    entry.x = move(entry.x, x);
    entry.life = fade(entry.life, 1);
  });
  for (const entry of visuals.log.slice(log.length)) entry.life = fade(entry.life, 0);
  while (visuals.log.length > log.length && (visuals.log.at(-1)?.life ?? 0) < 0.02) {
    visuals.log.pop();
  }
}

function updateLookup(visuals: LsmVisuals, view: LookupView | null, fade: Ease): void {
  const shown = visuals.lookup;
  if (view && (!shown || shown.view.id === view.id || shown.opacity < 0.05)) {
    visuals.lookup = { view, opacity: fade(shown?.view.id === view.id ? shown.opacity : 0, 1) };
    return;
  }
  // A finished one stays up until the next starts, so its count can be read.
  if (view && shown) shown.opacity = fade(shown.opacity, 0);
  else if (shown) shown.view = { ...shown.view, stepsElapsed: shown.view.steps.length };
}

/** Everything one frame needs. */
export interface LsmFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: LsmSnapshot;
  current: LsmSnapshot;
  alpha: number;
  visuals: LsmVisuals;
  palette: RenderPalette;
  /** The dot in the shaft and the merge's sweep; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the LSM scene. */
export function drawLsmScene(frame: LsmFrame): void {
  const { ctx, width, height } = frame;
  const fit = fitScene(width, height, LSM_SCENE_WIDTH, LSM_SCENE_HEIGHT);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  drawSurface(frame);
  drawLayers(frame);
  drawLog(frame);
  if (frame.animate) drawSweep(frame);
  drawShaft(frame);
  drawCaptions(frame);
  drawLane(frame);
  ctx.restore();
}

/** The line memory floats above: everything under it survives a crash. */
function drawSurface({ ctx, palette }: LsmFrame): void {
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 4]);
  ctx.beginPath();
  ctx.moveTo(LEFT, SURFACE_Y);
  ctx.lineTo(COLUMNS.right, SURFACE_Y);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawLayers({ ctx, visuals, palette, current }: LsmFrame): void {
  for (const [id, layer] of visuals.layers) {
    const inMemory = id === current.memoryId;
    const width = COLUMNS.right - COLUMNS.left;
    ctx.beginPath();
    ctx.roundRect(COLUMNS.left, layer.y, width, layer.height, Math.min(6, layer.height / 3));
    ctx.fillStyle = palette.raised;
    ctx.globalAlpha = 0.8 * layer.life * (inMemory ? 1 - visuals.down * 0.6 : 1);
    ctx.fill();
    for (const [color, strength] of [
      [palette.line, 0.85],
      [palette.served, layer.read * 0.9],
      [palette.warm, inMemory ? visuals.stalled : 0],
      [palette.dropped, inMemory ? visuals.down : 0],
    ] as const) {
      if (strength < 0.02) continue;
      ctx.strokeStyle = color;
      ctx.globalAlpha = strength * layer.life;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  // Bars go on after every box, since during a merge they cross from one to another.
  for (const layer of visuals.layers.values()) {
    for (const [key, bar] of layer.bars) {
      const tall = barHeight(key, bar.room);
      const x = columnX(key) - BAR_WIDTH / 2;
      ctx.beginPath();
      ctx.roundRect(x, bar.y - tall, BAR_WIDTH, tall, Math.min(1.4, tall / 2));
      const body = bar.life * lerp(0.8, 0.22, bar.stale) * (1 - layer.skipped * 0.45);
      for (const [color, strength] of [
        [palette.balancer, body * (1 - bar.settled)],
        [palette.served, body * bar.settled],
        [palette.warm, bar.hit * bar.life],
      ] as const) {
        if (strength < 0.02) continue;
        ctx.fillStyle = color;
        ctx.globalAlpha = strength;
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** The log keeps arrival order, so it looks jagged beside the sorted memory. */
function drawLog({ ctx, visuals, palette, current }: LsmFrame): void {
  ctx.beginPath();
  ctx.roundRect(LOG.left, MEMORY.top, LOG.right - LOG.left, MEMORY.height, 6);
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.85;
  if (!current.logging) ctx.setLineDash([3, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
  const room = MEMORY.height;
  for (const { key, x, life } of visuals.log) {
    const tall = barHeight(key, room) * settleEase(life);
    ctx.beginPath();
    ctx.roundRect(x - 1.5, MEMORY.top + room - 1.5 - tall, 3, tall, 1.2);
    ctx.fillStyle = palette.mist;
    ctx.globalAlpha = life * 0.8;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Where the merge is: a soft line over the tables it reads and the one it writes. */
function drawSweep({ ctx, previous, current, alpha, visuals, palette }: LsmFrame): void {
  const { merge } = current;
  if (!merge) return;
  const before = previous.merge?.output.id === merge.output.id ? previous.merge.progress : 0;
  const progress = lerp(before, merge.progress, alpha);
  const top = visuals.layers.get(merge.inputs[0] as number);
  const bottom = visuals.layers.get(merge.output.id);
  if (!top || !bottom) return;
  const x = lerp(COLUMNS.left, COLUMNS.right, progress);
  const strength = clamp01(progress * 12) * clamp01((1 - progress) * 12);
  ctx.fillStyle = palette.request;
  ctx.globalAlpha = 0.1 * strength;
  ctx.fillRect(x - 14, top.y - 2, 14, bottom.y + bottom.height + 4 - top.y);
  ctx.globalAlpha = 0.9 * strength;
  ctx.fillRect(x - 0.7, top.y - 2, 1.4, bottom.y + bottom.height + 4 - top.y);
  ctx.globalAlpha = 1;
}

/** Steps of the shown lookup that are done, blended between two ticks. */
function blendSteps({ previous, current, alpha, visuals }: LsmFrame): number {
  const view = visuals.lookup?.view;
  if (!view) return 0;
  if (current.lookup?.id !== view.id) return view.stepsElapsed;
  const before = previous.lookup?.id === view.id ? previous.lookup.stepsElapsed : 0;
  return lerp(before, current.lookup.stepsElapsed, alpha);
}

/** The lookup's way down: a line along the key's column, with a dot at its tip. */
function drawShaft(frame: LsmFrame): void {
  const { ctx, visuals, palette, current, animate } = frame;
  const { lookup } = visuals;
  if (!lookup || !current.lookup || current.lookup.id !== lookup.view.id) return;
  const { steps, key } = lookup.view;
  const elapsed = blendSteps(frame);
  const at = Math.min(Math.floor(elapsed), steps.length - 1);
  const depthOf = (step: LookupStep | undefined) => {
    const layer = step && visuals.layers.get(step.table);
    return layer ? layer.y + layer.height / 2 : MEMORY.top - DROP_RISE / 2;
  };
  const from = depthOf(steps[at - 1]);
  // Moves in the first half of a step and rests on the layer for the second.
  const y = lerp(from, depthOf(steps[at]), travelEase((elapsed - at) * 2));
  const x = columnX(key);
  const top = MEMORY.top - DROP_RISE / 2;
  ctx.strokeStyle = palette.warm;
  ctx.lineWidth = 1.2;
  ctx.globalAlpha = lookup.opacity * 0.6;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, y);
  ctx.stroke();
  ctx.globalAlpha = lookup.opacity;
  ctx.fillStyle = palette.warm;
  if (animate) {
    ctx.shadowColor = palette.warm;
    ctx.shadowBlur = 12;
  }
  ctx.beginPath();
  ctx.arc(x, y, PACKET_RADIUS * 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

/** What is special right now, or nothing. */
function statusOf({ outage, stalled, lastCrash }: LsmSnapshot): string {
  if (outage?.stage === 'down') {
    const lost = lastCrash?.lost ?? 0;
    return lost > 0 ? `crashed, ${lost} lost for good` : 'crashed, memory is gone';
  }
  if (outage) return 'reading the log back';
  return stalled ? 'too many tables, writes wait' : '';
}

function drawCaptions({ ctx, current, visuals, palette }: LsmFrame): void {
  const captionY = MEMORY.top - CAPTION_RISE;
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.textAlign = 'left';
  ctx.fillText(`memory, ${current.memory.length} of ${MEMORY_KEYS} keys`, LEFT, captionY);
  ctx.fillText(current.logging ? 'log, on disk' : 'log is off', LOG.left, captionY);
  ctx.fillText(
    current.tables.length === 0 ? 'nothing on disk yet' : 'disk, newest table on top',
    LEFT,
    DISK.top - CAPTION_RISE + 1,
  );

  const status = statusOf(current);
  if (status) {
    ctx.font = readableFont(ctx, TITLE_FONT);
    ctx.textAlign = 'right';
    ctx.fillStyle = current.outage ? palette.dropped : palette.warm;
    ctx.globalAlpha = current.outage ? 1 : visuals.stalled;
    ctx.fillText(status, COLUMNS.right, captionY);
    ctx.globalAlpha = 1;
  }

  // What each table told the lookup, beside it.
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.textAlign = 'left';
  const done = current.lookup?.steps.slice(0, Math.floor(current.lookup.stepsElapsed + 1e-9)) ?? [];
  for (const step of done) {
    const layer = visuals.layers.get(step.table);
    if (!layer || step.kind === 'memory') continue;
    const skipped = step.kind === 'skip';
    ctx.globalAlpha = (skipped ? layer.skipped : layer.read) * layer.life;
    ctx.fillStyle = step.found ? palette.warm : skipped ? palette.mist : palette.served;
    const label = step.found ? 'found' : skipped ? 'skipped' : 'not here';
    ctx.fillText(label, GUTTER_X, layer.y + layer.height / 2 + 3);
  }
  ctx.globalAlpha = 1;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** One pip for each table the lookup came to: filled if it was read, hollow if skipped. */
function drawLane(frame: LsmFrame): void {
  const { ctx, visuals, palette } = frame;
  const { y } = LANE;
  ctx.strokeStyle = palette.line;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(LANE.left, y);
  ctx.lineTo(LANE.right, y);
  ctx.stroke();
  const { lookup } = visuals;
  ctx.globalAlpha = lookup?.opacity ?? 1;
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.fillText(lookup ? `look up ${lookup.view.key}` : 'lookups', LEFT, y + 4);
  if (lookup) {
    const onDisk = lookup.view.steps.slice(1);
    const elapsed = blendSteps(frame) - 1;
    const pitch = Math.min(LANE.maxPitch, (LANE.right - LANE.left) / Math.max(onDisk.length, 1));
    onDisk.forEach((step, index) => {
      const grown = settleEase(elapsed - index);
      if (grown <= 0) return;
      const height = LANE.height * grown;
      const color = step.found ? palette.warm : palette.served;
      ctx.globalAlpha = lookup.opacity * grown;
      ctx.beginPath();
      ctx.roundRect(LANE.left + index * pitch, y - height / 2, pitch * 0.7, height, 3);
      ctx.fillStyle = step.kind === 'skip' ? palette.base : color;
      ctx.fill();
      if (step.kind !== 'skip') return;
      ctx.strokeStyle = palette.mist;
      ctx.stroke();
    });
    const finished = elapsed + 1 >= lookup.view.steps.length - 1e-6;
    const last = lookup.view.steps.at(-1);
    const reads = onDisk
      .slice(0, Math.max(Math.floor(elapsed + 1e-9), 0))
      .filter((step) => step.kind === 'read').length;
    ctx.globalAlpha = lookup.opacity;
    ctx.textAlign = 'right';
    ctx.fillStyle = finished ? (last?.found ? palette.warm : palette.ink) : palette.mist;
    ctx.fillText(plural(reads, 'read'), RIGHT, y + 4);
  }
  ctx.globalAlpha = 1;
}
