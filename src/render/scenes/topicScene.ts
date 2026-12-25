/**
 * Drawing for the Kafka lesson. Laid out in a fixed 400 x 310 design space
 * and scaled to fit, like the other scenes.
 *
 * Every partition is a column that fills from the top: a new message lands
 * on top and everything older sinks one place. Reading takes nothing away.
 * It only moves a team's bookmark up the side of the column, so what is
 * above the bookmark is still to do and what is below it has been read.
 *
 * Consumers are bars under the columns, exactly as wide as the partitions
 * they read. That makes the rules of a group visible: no column is ever
 * shared, and a consumer without a column has nothing to do.
 *
 * A message's color is its order, so one order in one column reads as one
 * color, and the same order scattered over columns as confetti.
 */
import { clamp01, easeToward, fitScene, lerp, type Curve, type Point } from '../geometry';
import { drawNode } from '../node';
import { drawTravelling, drawTravellingOn } from '../packet';
import { seriesColors, type RenderPalette } from '../palette';
import {
  MIX_UP_WINDOW,
  ORDER_STEPS,
  orderNumber,
  type ConsumerView,
  type PartitionView,
  type TopicMessage,
  type TopicSnapshot,
} from '../../sim/models/kafkaTopic';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const TOPIC_SCENE_WIDTH = 400;
export const TOPIC_SCENE_HEIGHT = 310;

const LEFT = 14;
const RIGHT = 386;
const PRODUCER = { x: 200, y: 21, radius: 12 };

/** The columns. Tiles stop growing at `maxTile`, so few partitions don't look like a table. */
const LANES = { headerY: 52, top: 60, bottom: 230, gutter: 11, maxTile: 92 };
const TILE = { height: 14, pitch: 17, radius: 5 };
/** Tiles narrower than this show their step as pips instead of a word. */
const WORD_WIDTH = 60;
/** Columns narrower than this shorten their header. */
const WIDE_LANE = 100;
/** Distance between a tile and the line the bookmark runs along. */
const RAIL_GAP = 6;
/** More unread messages than this turn a column's header warm. */
const FAR_BEHIND = 10;

const TEAM = { y: 247, height: 18, inset: 3 };
/** Idle consumers park left of the last column's line to the reports team. */
const IDLE = { right: 366, y: 271, size: 18, gap: 5 };
const REPORTS = { y: 294, height: 18 };
/** The reports team counts as catching up above this; small lags come and go all the time. */
const CATCHING_UP = 10;

const SINK_EASE_MS = 170;
const MARK_EASE_MS = 150;
const LAYOUT_EASE_MS = 300;
const FADE_EASE_MS = 190;

const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const TILE_FONT = '600 9.5px "Figtree Variable", system-ui, sans-serif';
const TITLE_FONT = '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif';
const NAME_FONT = '600 10.5px "Bricolage Grotesque Variable", system-ui, sans-serif';

interface TileVisual {
  message: TopicMessage;
  life: number;
  /** 1 once nobody needs it any more. */
  read: number;
  mixedUp: number;
  /** 1 while the shipping team is handling it. */
  busy: number;
}

interface LaneVisual {
  x: number;
  width: number;
  life: number;
  /** Length of the log, followed smoothly; the column sinks with it. */
  head: number;
  shipping: number;
  reports: number;
  tiles: Map<number, TileVisual>;
}

interface TeamVisual {
  x: number;
  y: number;
  width: number;
  life: number;
  busy: number;
  idle: number;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface TopicVisuals {
  lanes: LaneVisual[];
  team: Map<number, TeamVisual>;
  reports: number;
  /** How readable the line about the last mix-up is. */
  mixUp: number;
  /** Said last, so it can fade out after the sim has moved on. */
  mixUpText: string;
  clockMs: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createTopicVisuals(): TopicVisuals {
  return {
    lanes: [],
    team: new Map(),
    reports: 0,
    mixUp: 0,
    mixUpText: '',
    clockMs: 0,
    first: true,
  };
}

/** Where each of `count` columns goes: its middle and the room it has. */
export function lanePlaces(count: number): { x: number; width: number }[] {
  const width = (RIGHT - LEFT) / count;
  return Array.from({ length: count }, (_, lane) => ({ x: LEFT + (lane + 0.5) * width, width }));
}

/**
 * Where a consumer's bar goes: under all the partitions it reads, or parked
 * in the row below, counted from the right, when there are none for it.
 */
export function consumerPlace(
  partitions: readonly number[],
  partitionCount: number,
  idleIndex: number,
): { x: number; y: number; width: number } {
  if (partitions.length === 0) {
    const x = IDLE.right - IDLE.size / 2 - idleIndex * (IDLE.size + IDLE.gap);
    return { x, y: IDLE.y, width: IDLE.size };
  }
  const lane = (RIGHT - LEFT) / partitionCount;
  const first = partitions[0] as number;
  return {
    x: LEFT + (first + partitions.length / 2) * lane,
    y: TEAM.y,
    width: partitions.length * lane - TEAM.inset * 2,
  };
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateTopicVisuals(
  visuals: TopicVisuals,
  snapshot: TopicSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  const fade = (from: number, to: number) => easeToward(from, to, ms, FADE_EASE_MS);
  const glide = (from: number, to: number) => easeToward(from, to, ms, LAYOUT_EASE_MS);
  visuals.clockMs += frameMs;

  // A reset leaves fewer partitions than there were.
  visuals.lanes.length = Math.min(visuals.lanes.length, snapshot.partitions.length);
  const places = lanePlaces(snapshot.partitions.length);
  const busy = new Map(
    snapshot.consumers.flatMap(({ work }) => (work ? [[work.partition, work.offset]] : [])),
  );
  snapshot.partitions.forEach((partition, at) => {
    const place = places[at] as { x: number; width: number };
    const { length, shipping, reports } = partition;
    const lane = (visuals.lanes[at] ??= {
      // A new column slides in from the right edge.
      x: RIGHT,
      width: place.width,
      life: 0,
      head: length,
      shipping,
      reports: reports ?? 0,
      tiles: new Map(),
    });
    lane.x = glide(lane.x, place.x);
    lane.width = glide(lane.width, place.width);
    lane.life = fade(lane.life, 1);
    lane.head = easeToward(lane.head, length, ms, SINK_EASE_MS);
    lane.shipping = easeToward(lane.shipping, shipping, ms, MARK_EASE_MS);
    // Stays where it was while the team fades out.
    if (reports !== null) {
      // A team that has only just joined starts at its place instead of flying there.
      const from = visuals.reports < 0.02 ? reports : lane.reports;
      lane.reports = easeToward(from, reports, ms, MARK_EASE_MS);
    }
    updateTiles(lane, partition, busy.get(at), fade);
  });

  const present = new Set(snapshot.consumers.map(({ id }) => id));
  let idleIndex = 0;
  for (const { id, partitions, work } of snapshot.consumers) {
    const idle = partitions.length === 0;
    const place = consumerPlace(partitions, snapshot.partitions.length, idle ? idleIndex++ : 0);
    const bar = visuals.team.get(id) ?? { ...place, life: 0, busy: 0, idle: idle ? 1 : 0 };
    bar.x = glide(bar.x, place.x);
    bar.y = glide(bar.y, place.y);
    bar.width = glide(bar.width, place.width);
    bar.life = fade(bar.life, 1);
    bar.busy = fade(bar.busy, work ? 1 : 0);
    bar.idle = fade(bar.idle, idle ? 1 : 0);
    visuals.team.set(id, bar);
  }
  for (const [id, bar] of visuals.team) {
    if (present.has(id)) continue;
    bar.life = fade(bar.life, 0);
    if (bar.life < 0.02) visuals.team.delete(id);
  }

  visuals.reports = fade(visuals.reports, snapshot.reports ? 1 : 0);
  const { lastMixUp, streak } = snapshot;
  if (lastMixUp) {
    const { order, step, before } = lastMixUp;
    visuals.mixUpText = `${orderNumber(order)} ${ORDER_STEPS[step]} before ${ORDER_STEPS[before]}`;
  }
  // Old news after a while without another one.
  visuals.mixUp = fade(visuals.mixUp, lastMixUp && streak < MIX_UP_WINDOW ? 1 : 0);
  visuals.first = false;
}

function updateTiles(
  lane: LaneVisual,
  { messages, shipping, reports }: PartitionView,
  busyOffset: number | undefined,
  fade: (from: number, to: number) => number,
): void {
  const needed = Math.min(shipping, reports ?? Number.POSITIVE_INFINITY);
  for (const message of messages) {
    const { offset, mixedUp } = message;
    const read = offset < needed ? 1 : 0;
    const fresh = { message, life: 0, read, mixedUp: mixedUp ? 1 : 0, busy: 0 };
    const tile = lane.tiles.get(offset) ?? fresh;
    tile.message = message;
    tile.life = fade(tile.life, 1);
    tile.read = fade(tile.read, read);
    tile.mixedUp = fade(tile.mixedUp, mixedUp ? 1 : 0);
    tile.busy = fade(tile.busy, offset === busyOffset ? 1 : 0);
    lane.tiles.set(offset, tile);
  }
  // Whatever left the snapshot has sunk out of sight already. After a reset
  // the log is shorter than before, and its old tiles go at once.
  const first = messages[0]?.offset ?? 0;
  const last = messages.at(-1)?.offset ?? -1;
  for (const offset of lane.tiles.keys()) {
    if (offset < first || offset > last) lane.tiles.delete(offset);
  }
}

/** Everything one frame needs. */
export interface TopicFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: TopicSnapshot;
  current: TopicSnapshot;
  alpha: number;
  visuals: TopicVisuals;
  palette: RenderPalette;
  /** Travelling messages and a breathing producer; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the Kafka scene. */
export function drawTopicScene(frame: TopicFrame): void {
  const { ctx, width, height, palette } = frame;
  const fit = fitScene(width, height, TOPIC_SCENE_WIDTH, TOPIC_SCENE_HEIGHT);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  // Violet belongs to the shipping team, so no order wears it.
  const colors = seriesColors(palette).filter((color) => color !== palette.balancer);
  drawRails(frame);
  drawTiles(frame, colors);
  drawBookmarks(frame);
  drawHeaders(frame);
  if (frame.animate) {
    drawReading(frame, colors);
    drawSending(frame, colors);
  }
  drawTeam(frame);
  drawReports(frame);
  drawTop(frame);
  ctx.restore();
}

const orderColor = (order: number, colors: readonly string[]) =>
  colors[order % colors.length] as string;

const tileWidth = ({ width }: LaneVisual) => Math.min(width - LANES.gutter * 2, LANES.maxTile);

/** Height at which a log position starts; the end of the log is the top of the column. */
const offsetY = ({ head }: LaneVisual, offset: number) => LANES.top + (head - offset) * TILE.pitch;
/** Where a bookmark sits: the line between read and unread, or the bottom if that is out of view. */
const markY = (lane: LaneVisual, offset: number) =>
  Math.min(Math.max(offsetY(lane, offset), LANES.top), LANES.bottom);

const railX = (lane: LaneVisual, side: -1 | 1) => lane.x + side * (tileWidth(lane) / 2 + RAIL_GAP);

/** Both teams' lines: solid where they have read, faint where they still have to. */
function drawRails({ ctx, visuals, palette }: TopicFrame): void {
  const rail = (
    lane: LaneVisual,
    side: -1 | 1,
    offset: number,
    endY: number,
    color: string,
    alpha: number,
  ) => {
    if (alpha < 0.02) return;
    const x = railX(lane, side);
    const line = (from: number, to: number, strength: number) => {
      ctx.globalAlpha = alpha * strength;
      ctx.beginPath();
      ctx.moveTo(x, from);
      ctx.lineTo(x, to);
      ctx.stroke();
    };
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    const y = markY(lane, offset);
    line(LANES.top, y, 0.16);
    line(y, endY, 0.55);
  };
  for (const lane of visuals.lanes) {
    rail(lane, -1, lane.shipping, TEAM.y, palette.balancer, lane.life);
    rail(lane, 1, lane.reports, REPORTS.y, palette.ink, lane.life * visuals.reports * 0.6);
  }
  ctx.globalAlpha = 1;
}

function drawTiles({ ctx, visuals, palette }: TopicFrame, colors: readonly string[]): void {
  for (const lane of visuals.lanes) {
    const width = tileWidth(lane);
    for (const { message, life, read, mixedUp, busy } of lane.tiles.values()) {
      const y = offsetY(lane, message.offset) - TILE.pitch / 2;
      // Tiles appear under the header and dissolve at the bottom of the column.
      const edge = clamp01((y - LANES.top + 4) / 10) * clamp01((LANES.bottom + 4 - y) / 22);
      const strength = life * lane.life * edge;
      if (strength < 0.02) continue;
      const color = orderColor(message.order, colors);
      ctx.beginPath();
      ctx.roundRect(lane.x - width / 2, y - TILE.height / 2, width, TILE.height, TILE.radius);
      ctx.globalAlpha = strength;
      ctx.fillStyle = palette.raised;
      ctx.fill();
      ctx.fillStyle = color;
      ctx.globalAlpha = strength * (lerp(0.34, 0.07, read) + busy * 0.2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1 + busy * 0.8;
      ctx.globalAlpha = strength * lerp(0.95, 0.3, read) * (1 - mixedUp);
      ctx.stroke();
      if (mixedUp > 0.02) {
        // Dashed as well as red, so it doesn't depend on the color alone.
        ctx.strokeStyle = palette.dropped;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 2.5]);
        ctx.globalAlpha = strength * mixedUp;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const ink = strength * lerp(1, 0.62, read);
      drawTileText(ctx, lane.x, y, width, message, color, ink, palette);
    }
  }
  ctx.globalAlpha = 1;
}

/** "12 paid", or "12" and a pip per step taken when there is no room for the word. */
function drawTileText(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  { order, step }: TopicMessage,
  color: string,
  strength: number,
  palette: RenderPalette,
): void {
  const words = clamp01((width - WORD_WIDTH) / 6);
  const number = String(orderNumber(order));
  ctx.font = readableFont(ctx, TILE_FONT);
  ctx.fillStyle = palette.ink;
  if (words > 0.02) {
    ctx.textAlign = 'center';
    ctx.globalAlpha = strength * words;
    ctx.fillText(`${number} ${ORDER_STEPS[step]}`, x, y + 3.3);
  }
  if (words > 0.98) return;
  ctx.globalAlpha = strength * (1 - words);
  ctx.textAlign = 'right';
  ctx.fillText(number, x - 2.5, y + 3.3);
  ctx.fillStyle = color;
  ORDER_STEPS.forEach((_, at) => {
    ctx.globalAlpha = strength * (1 - words) * (at <= step ? 1 : 0.25);
    ctx.beginPath();
    ctx.arc(x + 2.5 + at * 4.2, y, 1.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** A flag on each line, pointing at the place the team reads next. */
function drawBookmarks({ ctx, visuals, palette }: TopicFrame): void {
  const flag = (lane: LaneVisual, side: -1 | 1, offset: number, color: string, alpha: number) => {
    if (alpha < 0.02) return;
    const y = markY(lane, offset);
    const x = railX(lane, side);
    const inward = -side;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - inward * 2.5, y - 4.5);
    ctx.lineTo(x + inward * 5, y);
    ctx.lineTo(x - inward * 2.5, y + 4.5);
    ctx.closePath();
    ctx.fill();
  };
  for (const lane of visuals.lanes) {
    flag(lane, -1, lane.shipping, palette.balancer, lane.life);
    flag(lane, 1, lane.reports, palette.ink, lane.life * visuals.reports);
  }
  ctx.globalAlpha = 1;
}

/** Each column's name, and how far the shipping team has read in it. */
function drawHeaders({ ctx, current, visuals, palette }: TopicFrame): void {
  ctx.font = readableFont(ctx, SMALL_FONT);
  for (const { id, length, shipping } of current.partitions) {
    const lane = visuals.lanes[id] as LaneVisual;
    const wide = lane.width >= WIDE_LANE;
    const half = tileWidth(lane) / 2 + RAIL_GAP + 2;
    ctx.globalAlpha = lane.life;
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.ink;
    ctx.fillText(wide ? `partition ${id}` : `P${id}`, lane.x - half, LANES.headerY);
    ctx.textAlign = 'right';
    ctx.fillStyle = length - shipping > FAR_BEHIND ? palette.warm : palette.mist;
    ctx.fillText(`${shipping}${wide ? ' of ' : '/'}${length}`, lane.x + half, LANES.headerY);
  }
  ctx.globalAlpha = 1;
}

/** What a consumer is handling slides down the line to its bar. */
function drawReading(
  { ctx, previous, current, alpha, visuals }: TopicFrame,
  colors: readonly string[],
): void {
  for (const { id, work } of current.consumers) {
    if (!work) continue;
    const lane = visuals.lanes[work.partition] as LaneVisual;
    const last = previous.consumers.find((other) => other.id === id)?.work;
    const same = last?.partition === work.partition && last.offset === work.offset;
    const t = lerp(same ? last.progress : 0, work.progress, alpha);
    const x = railX(lane, -1);
    const from = markY(lane, work.offset + 0.5);
    const path = (along: number): Point => ({ x, y: lerp(from, TEAM.y, along) });
    drawTravellingOn(ctx, path, t, orderColor(work.order, colors), 0.75);
  }
}

function drawSending(
  { ctx, previous, current, alpha, visuals }: TopicFrame,
  colors: readonly string[],
): void {
  const before = new Map(previous.sending.map(({ id, progress }) => [id, progress]));
  const from = { x: PRODUCER.x, y: PRODUCER.y + PRODUCER.radius };
  for (const { id, order, partition, progress } of current.sending) {
    const to = { x: (visuals.lanes[partition] as LaneVisual).x, y: LANES.top };
    const midY = (from.y + to.y) / 2;
    const curve: Curve = [from, { x: from.x, y: midY }, { x: to.x, y: midY }, to];
    const t = lerp(before.get(id) ?? 0, progress, alpha);
    drawTravelling(ctx, curve, t, orderColor(order, colors));
  }
}

function drawBar(
  ctx: CanvasRenderingContext2D,
  { x, y, width }: { x: number; y: number; width: number },
  height: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x - width / 2, y - height / 2, width, height, height / 2);
}

function labelOf({ id }: Pick<ConsumerView, 'id'>, width: number, ctx: CanvasRenderingContext2D) {
  const name = `shipping ${id + 1}`;
  return ctx.measureText(name).width <= width - 8 ? name : String(id + 1);
}

/** The shipping team: one bar per consumer, as wide as the partitions it reads. */
function drawTeam({ ctx, current, visuals, palette }: TopicFrame): void {
  ctx.textAlign = 'center';
  ctx.font = readableFont(ctx, NAME_FONT);
  for (const [id, bar] of visuals.team) {
    const color = bar.idle > 0.5 ? palette.mist : palette.balancer;
    drawBar(ctx, bar, TEAM.height);
    ctx.globalAlpha = bar.life;
    ctx.fillStyle = palette.raised;
    ctx.fill();
    ctx.fillStyle = color;
    ctx.globalAlpha = bar.life * (0.14 + bar.busy * 0.24);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = bar.life * (0.6 + bar.busy * 0.4);
    ctx.stroke();
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = bar.life * lerp(1, 0.7, bar.idle);
    ctx.fillText(labelOf({ id }, bar.width, ctx), bar.x, bar.y + 3.7);
  }
  if (current.idle > 0) {
    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.warm;
    ctx.globalAlpha = 1;
    const x = IDLE.right - current.idle * (IDLE.size + IDLE.gap) - 1;
    ctx.fillText('idle', x, IDLE.y + 3.3);
  }
  ctx.globalAlpha = 1;
}

/** The second team, or the empty place where it would be. */
function drawReports({ ctx, current, visuals, palette }: TopicFrame): void {
  const on = visuals.reports;
  const bar = { x: (LEFT + RIGHT) / 2, y: REPORTS.y, width: RIGHT - LEFT - TEAM.inset * 2 };
  ctx.font = readableFont(ctx, NAME_FONT);
  ctx.textAlign = 'center';
  drawBar(ctx, bar, REPORTS.height);
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.line;
  ctx.globalAlpha = 1 - on;
  ctx.setLineDash([3, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = palette.mist;
  ctx.fillText('room for a second team', bar.x, bar.y + 3.7);

  ctx.globalAlpha = on;
  ctx.fillStyle = palette.raised;
  ctx.fill();
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = on * 0.1;
  ctx.fill();
  ctx.strokeStyle = palette.ink;
  ctx.globalAlpha = on * 0.7;
  ctx.stroke();
  ctx.globalAlpha = on;
  const behind = (current.reports?.waiting ?? 0) > CATCHING_UP;
  ctx.fillText(behind ? 'reports, catching up' : 'reports', bar.x, bar.y + 3.7);
  ctx.globalAlpha = 1;
}

/** The producer, the rule it follows, and the last thing that went wrong. */
function drawTop({ ctx, current, visuals, palette, animate }: TopicFrame): void {
  drawNode(ctx, {
    at: PRODUCER,
    color: palette.ink,
    palette,
    radius: PRODUCER.radius,
    clockMs: visuals.clockMs,
    animate,
  });
  ctx.textAlign = 'left';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.ink;
  ctx.fillText('orders', LEFT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText('shop', PRODUCER.x + PRODUCER.radius + 6, PRODUCER.y + 3.5);
  const rule = current.routing === 'key' ? 'one order, one partition' : 'to any partition';
  ctx.fillText(rule, LEFT, 33);

  ctx.textAlign = 'right';
  ctx.globalAlpha = visuals.mixUp;
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.dropped;
  ctx.fillText(visuals.mixUpText, RIGHT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText('handled in the wrong order', RIGHT, 33);
  ctx.globalAlpha = 1;
}
