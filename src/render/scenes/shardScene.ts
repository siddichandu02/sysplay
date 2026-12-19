/**
 * Drawing for the sharding lesson. Laid out in a fixed 400 x 310 design
 * space and scaled to fit, like the other scenes.
 *
 * On the left is the hash ring with every key as a dot that never moves,
 * because its hash never changes. Only its color does: that is the server
 * holding it. With a ring the colors form stretches, and a new server takes
 * one bite out of them. With the remainder rule they are confetti, and a new
 * server recolors nearly everything.
 *
 * On the right is a row per server with the requests its keys bring in,
 * measured against what it can answer.
 */
import {
  clamp01,
  easeToward,
  fitScene,
  lerp,
  linkCurve,
  type Curve,
  type Point,
} from '../geometry';
import { drawNode } from '../node';
import {
  blendProgress,
  drawBurst,
  drawFall,
  drawTravelling,
  drawTravellingOn,
  packetsById,
} from '../packet';
import type { RenderPalette } from '../palette';
import {
  HOT_KEY,
  KEY_COUNT,
  SHARD_LIMIT,
  SHARD_NAMES,
  type RingPoint,
  type ShardId,
  type ShardSnapshot,
} from '../../sim/models/shardRing';

/** Size of the design space the layout is drawn in. */
export const SHARD_SCENE_WIDTH = 400;
export const SHARD_SCENE_HEIGHT = 310;

const RING = { x: 132, y: 157, radius: 103, width: 7 };
/** Keys sit just inside the ring, on three lanes so close hashes don't overlap. */
const KEYS = { inset: 14, lanes: 3, laneGap: 7, radius: 2.5 };
/**
 * Markers shrink as a server gets more points. Once they are small they fade
 * out too: by then the stretches say it all and the dots would only be noise.
 */
const POINT = { radius: 6, shrink: 0.85, min: 1.7, fadeFrom: 3.5 };
/** Servers with more points than this are told apart by color alone. */
const NAMED_POINTS = 2;
const POINT_NAME_GAP = 15;
/** Closest two names may stand, as a part of the ring. */
const NAME_SPACING = 0.032;

const ROWS = { midY: 160, pitch: 41 };
const NODE = { x: 284, radius: 11 };
const BAR = { left: 307, right: 388, height: 7 };
/** Load that fills a bar. The limit sits in the middle, so "over" has room to show. */
const BAR_LOAD = SHARD_LIMIT * 2;
/** How far keys being copied swing out to the left of the rows. */
const COPY_SWING = 40;

const RING_EASE_MS = 300;
const ROW_EASE_MS = 300;
const FADE_EASE_MS = 200;
/** A key that has just arrived swells and settles again. */
const POP_EASE_MS = 420;
const POP_GROWTH = 2.4;
/** Closer to fully grown than this counts as done. */
const SETTLED = 0.995;

const SMALL_FONT = '500 10px "Figtree Variable", system-ui, sans-serif';
const LABEL_FONT = '500 11px "Figtree Variable", system-ui, sans-serif';
const TITLE_FONT = '600 14px "Bricolage Grotesque Variable", system-ui, sans-serif';
const NAME_FONT = '600 11.5px "Bricolage Grotesque Variable", system-ui, sans-serif';

interface PointVisual {
  server: ShardId;
  at: number;
  /** 0 to 1: how much of its stretch it has taken. */
  life: number;
  leaving: boolean;
}

interface KeyVisual {
  from: ShardId;
  to: ShardId;
  /** 0 to 1 between the two colors. */
  mix: number;
  pop: number;
}

interface RowVisual {
  y: number;
  life: number;
  load: number;
  hot: number;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface ShardVisuals {
  points: Map<string, PointVisual>;
  keys: KeyVisual[];
  rows: Map<ShardId, RowVisual>;
  pointRadius: number;
  /** How readable the names next to the points are. */
  names: number;
  hot: number;
  clockMs: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createShardVisuals(): ShardVisuals {
  return {
    points: new Map(),
    keys: [],
    rows: new Map(),
    pointRadius: POINT.radius,
    names: 1,
    hot: 0,
    clockMs: 0,
    first: true,
  };
}

/** Part of the ring from one place clockwise to another; a lone point owns all of it. */
export function clockwise(from: number, to: number): number {
  const span = (to - from + 1) % 1;
  return span === 0 ? 1 : span;
}

/**
 * Where the names of points at `places` (sorted) go: next to their point, or
 * pushed apart a little where two points nearly touch.
 */
export function spreadNames(places: readonly number[]): number[] {
  const names = [...places];
  for (let i = 1; i < names.length; i += 1) {
    const short = NAME_SPACING - ((names[i] as number) - (names[i - 1] as number));
    if (short <= 0) continue;
    names[i - 1] = (names[i - 1] as number) - short / 2;
    names[i] = (names[i] as number) + short / 2;
  }
  return names;
}

/** Middle of each server's row, with the whole list centered. */
export function rowPositions(count: number): number[] {
  return Array.from(
    { length: count },
    (_, row) => ROWS.midY + (row - (count - 1) / 2) * ROWS.pitch,
  );
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateShardVisuals(
  visuals: ShardVisuals,
  snapshot: ShardSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  visuals.clockMs += frameMs;
  updatePoints(visuals, snapshot.points, ms);

  const radius = POINT.radius - POINT.shrink * Math.log2(snapshot.pointsPerServer);
  visuals.pointRadius = easeToward(
    visuals.pointRadius,
    Math.max(radius, POINT.min),
    ms,
    RING_EASE_MS,
  );
  const named = snapshot.pointsPerServer <= NAMED_POINTS ? 1 : 0;
  visuals.names = easeToward(visuals.names, named, ms, FADE_EASE_MS);
  visuals.hot = easeToward(visuals.hot, snapshot.hot ? 1 : 0, ms, FADE_EASE_MS);

  for (const { id, owner } of snapshot.keys) {
    const key = (visuals.keys[id] ??= { from: owner, to: owner, mix: 1, pop: 0 });
    if (key.to !== owner) {
      Object.assign(key, { from: key.to, to: owner, mix: 0, pop: 1 });
    }
    key.mix = easeToward(key.mix, 1, ms, FADE_EASE_MS);
    key.pop = easeToward(key.pop, 0, ms, POP_EASE_MS);
  }

  const places = rowPositions(snapshot.servers.length);
  snapshot.servers.forEach(({ id, load, hot }, at) => {
    const y = places[at] as number;
    const row = visuals.rows.get(id) ?? { y, life: 0, load: 0, hot: 0 };
    row.y = easeToward(row.y, y, ms, ROW_EASE_MS);
    row.life = easeToward(row.life, 1, ms, FADE_EASE_MS);
    row.load = easeToward(row.load, load, ms, ROW_EASE_MS);
    row.hot = easeToward(row.hot, hot ? 1 : 0, ms, FADE_EASE_MS);
    visuals.rows.set(id, row);
  });
  const present = new Set(snapshot.servers.map(({ id }) => id));
  for (const [id, row] of visuals.rows) {
    if (present.has(id)) continue;
    row.life = easeToward(row.life, 0, ms, FADE_EASE_MS);
    if (row.life < 0.02) visuals.rows.delete(id);
  }
  visuals.first = false;
}

function updatePoints(visuals: ShardVisuals, points: readonly RingPoint[], ms: number): void {
  const present = new Set<string>();
  for (const { server, index, at } of points) {
    const id = `${server}:${index}`;
    present.add(id);
    const point = visuals.points.get(id) ?? { server, at, life: 0, leaving: false };
    point.leaving = false;
    point.life = easeToward(point.life, 1, ms, RING_EASE_MS);
    if (point.life > SETTLED) point.life = 1;
    visuals.points.set(id, point);
  }
  for (const [id, point] of visuals.points) {
    if (present.has(id)) continue;
    point.leaving = true;
    point.life = easeToward(point.life, 0, ms, RING_EASE_MS);
    if (point.life < 1 - SETTLED) visuals.points.delete(id);
  }
}

/** Everything one frame needs. */
export interface ShardFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: ShardSnapshot;
  current: ShardSnapshot;
  alpha: number;
  visuals: ShardVisuals;
  palette: RenderPalette;
  /** Travelling requests and keys, and breathing nodes; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the sharding scene. */
export function drawShardScene(frame: ShardFrame): void {
  const { ctx, width, height } = frame;
  const fit = fitScene(width, height, SHARD_SCENE_WIDTH, SHARD_SCENE_HEIGHT);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  const colors = shardColors(frame.palette);
  drawRing(frame, colors);
  drawKeys(frame, colors);
  drawCenter(frame);
  // Travellers go behind the rows, so they slip under the server they reach.
  if (frame.animate) {
    drawCopying(frame, colors);
    drawRequests(frame, colors);
  }
  drawRows(frame, colors);
  ctx.restore();
}

/**
 * One color per server. Red stays free for trouble, so the last two are
 * mixed from the others.
 */
function shardColors(palette: RenderPalette): readonly string[] {
  return [
    palette.request,
    palette.served,
    palette.balancer,
    palette.warm,
    `color-mix(in oklab, ${palette.balancer} 45%, ${palette.dropped})`,
    `color-mix(in oklab, ${palette.ink} 45%, ${palette.mist})`,
  ];
}

const angleOf = (at: number) => (at - 0.25) * Math.PI * 2;

function onRing(at: number, radius: number): Point {
  const angle = angleOf(at);
  return { x: RING.x + Math.cos(angle) * radius, y: RING.y + Math.sin(angle) * radius };
}

const keyRadius = (id: number) => RING.radius - KEYS.inset - (id % KEYS.lanes) * KEYS.laneGap;

/** Colors the stretch that ends at `at`, going back `span` of the ring. */
function drawStretch(ctx: CanvasRenderingContext2D, at: number, span: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(RING.x, RING.y, RING.radius, angleOf(at - span), angleOf(at));
  ctx.stroke();
}

function drawRing({ ctx, visuals, palette }: ShardFrame, colors: readonly string[]): void {
  ctx.lineWidth = RING.width;
  ctx.globalAlpha = 0.5;
  drawStretch(ctx, 1, 1, palette.line);
  ctx.globalAlpha = 1;

  const points = [...visuals.points.values()].sort((a, b) => a.at - b.at);
  const stretch = (list: readonly PointVisual[], index: number) =>
    clockwise((list.at(index - 1) as PointVisual).at, (list[index] as PointVisual).at);
  // Points that stay come first. One that comes or goes is painted over them,
  // growing out of its marker or shrinking back into it.
  const steady = points.filter(({ life, leaving }) => life === 1 && !leaving);
  steady.forEach(({ server, at }, index) => {
    drawStretch(ctx, at, stretch(steady, index), colors[server] as string);
  });
  points.forEach(({ server, at, life, leaving }, index) => {
    if (life === 1 && !leaving) return;
    drawStretch(ctx, at, stretch(points, index) * life, colors[server] as string);
  });

  const names = spreadNames(points.map(({ at }) => at));
  const { min, fadeFrom } = POINT;
  const marked = clamp01((visuals.pointRadius - min) / (fadeFrom - min));
  points.forEach(({ server, at, life }, index) => {
    const spot = onRing(at, RING.radius);
    ctx.fillStyle = colors[server] as string;
    ctx.strokeStyle = palette.raised;
    ctx.lineWidth = Math.min(2, visuals.pointRadius * 0.6);
    ctx.globalAlpha = clamp01(life * 2) * marked;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, visuals.pointRadius * (0.4 + 0.6 * life), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (visuals.names < 0.02) return;
    const label = onRing(names[index] as number, RING.radius + POINT_NAME_GAP);
    ctx.font = NAME_FONT;
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = life * visuals.names;
    ctx.fillText(SHARD_NAMES[server] as string, label.x, label.y + 4);
  });
  ctx.globalAlpha = 1;
}

function drawKeys(
  { ctx, current, visuals, palette, animate }: ShardFrame,
  colors: readonly string[],
): void {
  for (const { id, at } of current.keys) {
    const { from, to, mix, pop } = visuals.keys[id] as KeyVisual;
    const spot = onRing(at, keyRadius(id));
    const dot = (radius: number, color: string, alpha: number) => {
      if (alpha < 0.02) return;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    const hot = id === HOT_KEY ? visuals.hot : 0;
    if (hot > 0.02) {
      const pulse = animate ? 0.5 + 0.5 * Math.sin(visuals.clockMs / 260) : 0.5;
      dot(9 + pulse * 2.5, palette.dropped, hot * 0.28);
    }
    const radius = KEYS.radius + pop * POP_GROWTH + hot * 2;
    dot(radius, colors[from] as string, 1 - mix);
    dot(radius, colors[to] as string, mix);
  }
  ctx.globalAlpha = 1;
}

/** The rule in use and what the last change cost, in the middle of the ring. */
function drawCenter({ ctx, current, palette }: ShardFrame): void {
  const { placement, activeCount, moving, lastChange } = current;
  const ring = placement === 'ring';
  ctx.textAlign = 'center';
  ctx.font = TITLE_FONT;
  ctx.fillStyle = palette.ink;
  ctx.fillText(ring ? 'next point' : `hash ÷ ${activeCount}`, RING.x, RING.y - 12);
  ctx.font = LABEL_FONT;
  ctx.fillStyle = palette.mist;
  ctx.fillText(ring ? 'clockwise' : 'remainder picks', RING.x, RING.y + 4);
  if (!lastChange) return;
  ctx.fillStyle = moving > 0 ? palette.warm : palette.mist;
  const text = moving > 0 ? `${moving} still to copy` : `${lastChange.moved} of ${KEY_COUNT} moved`;
  ctx.fillText(text, RING.x, RING.y + 25);
}

const rowY = (visuals: ShardVisuals, server: ShardId) => visuals.rows.get(server)?.y ?? ROWS.midY;
const nodeAt = (visuals: ShardVisuals, server: ShardId): Point => ({
  x: NODE.x,
  y: rowY(visuals, server),
});

function drawCopying(
  { ctx, previous, current, alpha, visuals }: ShardFrame,
  colors: readonly string[],
): void {
  const before = new Map(previous.copying.map((copy) => [copy.key, copy]));
  for (const { key, from, to, progress } of current.copying) {
    const last = before.get(key);
    const t = lerp(last?.to === to ? last.progress : 0, progress, alpha);
    const a = nodeAt(visuals, from);
    const b = nodeAt(visuals, to);
    // Keys swing out by different amounts, so a crowd reads as a stream and not a line.
    const x = NODE.x - COPY_SWING * (0.6 + (key % 5) / 8);
    const curve: Curve = [a, { x, y: a.y }, { x, y: b.y }, b];
    drawTravelling(ctx, curve, t, colors[to] as string, 0.7);
  }
}

function drawRequests(
  { ctx, previous, current, alpha, visuals, palette }: ShardFrame,
  colors: readonly string[],
): void {
  const before = packetsById(previous.requests);
  for (const request of current.requests) {
    const { id, key, server, stage, exitAt, refused } = request;
    const t = blendProgress(before.get(id), request, alpha);
    const color = colors[server] as string;
    const at = current.keys[key]?.at ?? 0;
    const start = onRing(at, keyRadius(key));
    const node = nodeAt(visuals, server);
    if (stage === 'walk' && exitAt !== null) {
      const span = clockwise(at, exitAt);
      const path = (along: number) =>
        onRing(at + span * along, lerp(keyRadius(key), RING.radius, clamp01(along * 4)));
      drawTravellingOn(ctx, path, t, color);
    } else if (stage === 'fly') {
      const from = exitAt === null ? start : onRing(exitAt, RING.radius);
      drawTravelling(ctx, linkCurve(from, node), t, color);
    } else if (stage === 'done') {
      if (refused) drawFall(ctx, node, NODE.radius, id, t, palette.dropped);
      else drawBurst(ctx, node, NODE.radius, t, color);
    }
  }
}

function drawRows(
  { ctx, current, visuals, palette, animate }: ShardFrame,
  colors: readonly string[],
): void {
  const { left, right, height } = BAR;
  const limitX = lerp(left, right, SHARD_LIMIT / BAR_LOAD);
  let top = Number.POSITIVE_INFINITY;
  for (const [id, row] of visuals.rows) {
    const server = current.servers.find((other) => other.id === id);
    const color = colors[id] as string;
    top = Math.min(top, row.y);
    ctx.save();
    ctx.globalAlpha = row.life;
    // drawNode sets its own opacity, so a fading row passes it on as life.
    drawNode(ctx, {
      at: { x: NODE.x, y: row.y },
      color,
      palette,
      life: row.life,
      radius: NODE.radius,
      clockMs: visuals.clockMs,
      phase: id * 0.5,
      animate,
    });
    ctx.globalAlpha = row.life;
    ctx.fillStyle = palette.raised;
    ctx.beginPath();
    ctx.arc(NODE.x, row.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = NAME_FONT;
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.ink;
    ctx.fillText(SHARD_NAMES[id] as string, NODE.x, row.y + 4);

    const barY = row.y + 3;
    const over = row.load > SHARD_LIMIT + 0.01;
    ctx.beginPath();
    ctx.roundRect(left, barY, right - left, height, height / 2);
    ctx.fillStyle = palette.line;
    ctx.globalAlpha = row.life * 0.5;
    ctx.fill();
    ctx.clip();
    ctx.globalAlpha = row.life;
    const end = lerp(left, right, clamp01(row.load / BAR_LOAD));
    ctx.fillStyle = color;
    ctx.fillRect(left, barY, Math.min(end, limitX) - left, height);
    ctx.fillStyle = palette.dropped;
    ctx.fillRect(limitX, barY, Math.max(end - limitX, 0), height);
    ctx.restore();

    ctx.globalAlpha = row.life;
    ctx.fillStyle = palette.ink;
    ctx.fillRect(limitX - 0.6, barY - 2, 1.2, height + 4);

    ctx.font = SMALL_FONT;
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.mist;
    const keys = server?.keys ?? 0;
    const held = `${keys} key${keys === 1 ? '' : 's'}`;
    const label = server?.active === false ? 'moving out' : held;
    ctx.fillText(label, left, row.y - 4);
    if (row.hot > 0.02) {
      ctx.fillStyle = palette.dropped;
      ctx.globalAlpha = row.life * row.hot;
      ctx.beginPath();
      ctx.arc(left + ctx.measureText(label).width + 7, row.y - 7.3, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = row.life;
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = over ? palette.dropped : palette.ink;
    ctx.fillText(`${row.load.toFixed(1)}/s`, right, row.y - 4);
  }
  ctx.globalAlpha = 1;
  if (!Number.isFinite(top)) return;
  ctx.font = SMALL_FONT;
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.mist;
  ctx.fillText(`limit ${SHARD_LIMIT}/s`, limitX, top - 24);
}
