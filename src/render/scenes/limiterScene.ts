/**
 * Drawing for the rate limiting lesson. Clients on the left, the rate
 * limiter in the middle, the API server on the right with its queue, and a
 * timeline of every decision along the bottom. Laid out in a fixed 400 x 310
 * design space and scaled to fit, like the other scenes.
 *
 * The limiter's insides change with the algorithm, because that is the
 * lesson: windows are a row of pips that light up per request (a fixed
 * window clears them all at once on the second; a sliding window lets each
 * one drain away a second after it lit), the token bucket fills with coins
 * from a dripping tap, and the leaky bucket holds the waiting requests and
 * lets them drip out of a hole at a steady pace.
 *
 * The timeline makes the promise checkable: allowed requests on the top
 * lane, turned-away ones below, and a soft band over the busiest second,
 * which turns red when more got through than the limit.
 */
import {
  clamp01,
  easeToward,
  fitScene,
  lerp,
  linkCurve,
  settleEase,
  type Point,
} from '../geometry';
import { drawLink } from '../link';
import { drawLoadGlow, drawNode, NODE_RADIUS } from '../node';
import {
  blendProgress,
  drawBurst,
  drawFall,
  drawTravelling,
  packetsById,
  PACKET_RADIUS,
} from '../packet';
import type { RenderPalette } from '../palette';
import { drawQueue, levelColor, WARM_LEVEL } from '../queue';
import {
  busiestSecond,
  DECISION_HISTORY_MS,
  LIMIT_WINDOW_MS,
  MAX_LIMIT,
  type LimiterAlgorithm,
  type LimiterPacket,
  type LimiterSnapshot,
} from '../../sim/models/rateLimiter';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const LIMITER_SCENE_WIDTH = 400;
export const LIMITER_SCENE_HEIGHT = 310;

const LANE_Y = 108;
const CLIENT: Point = { x: 34, y: LANE_Y };
const SERVER: Point = { x: 350, y: LANE_Y };

/** The limiter's panel. */
const PANEL = { x: 90, y: 28, width: 200, height: 166, radius: 18 };
const PANEL_IN: Point = { x: PANEL.x, y: LANE_Y };
const PANEL_OUT: Point = { x: PANEL.x + PANEL.width, y: LANE_Y };
const PANEL_MID = PANEL.x + PANEL.width / 2;
const TITLE_Y = PANEL.y + 19;
const CAPTION_Y = PANEL.y + PANEL.height - 12;

/** Window pips: up to ten to a row. */
const PIP = { width: 12, height: 18, gap: 4, radius: 4, perRow: 10, rowGap: 6 };
/** The window's time bar under the pips. */
const WINDOW_BAR = { width: 156, y: LANE_Y + 34 };

/** Buckets: a tapered tub, with five places to a row from the bottom up. */
const BUCKET = { top: 66, bottom: 160, topWidth: 120, bottomWidth: 92 };
const BUCKET_COLUMNS = 5;
const BUCKET_CELL = 17;
const HOLE: Point = { x: PANEL_MID, y: BUCKET.bottom };
const TAP: Point = { x: PANEL_MID, y: BUCKET.top - 8 };
const COIN_RADIUS = 6.2;

/** The decision timeline. */
const TIMELINE = { x: 24, y: 232, width: 352, height: 56 };
/** Room on the left of the timeline for its lane names; dots scroll in the rest. */
const LANE_GUTTER = 62;
const ALLOWED_LANE = TIMELINE.y + 16;
const REJECTED_LANE = TIMELINE.y + 40;
const TIMELINE_DOT = 2.6;

const EASE_MS = 200;
const LOAD_EASE_MS = 260;
const HELD_EASE_MS = 140;
/** A fixed window's pips fade out together over this long when it resets. */
const RESET_FADE_MS = 380;
const GLOW_PULSE_HZ = { calm: 0.8, frantic: 1.3 };
/** Bursts fly a touch bigger, so they read as one client's flood. */
const BURST_SIZE = 1.25;
const LABEL_FONT = '500 11px "Figtree Variable", system-ui, sans-serif';
const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';

/** Plain names for the algorithms, as the panel shows them. */
export const ALGORITHM_LABELS: Record<LimiterAlgorithm, string> = {
  'fixed-window': 'fixed window',
  'sliding-window': 'sliding window',
  'token-bucket': 'token bucket',
  'leaky-bucket': 'leaky bucket',
};

/** Values that ease toward the sim each frame instead of jumping. */
export interface LimiterVisuals {
  /** Brightness of each window pip, 0 to 1. */
  pips: number[];
  tokens: number;
  serverLoad: number;
  /** Where each held request is drawn, eased toward its place in line. */
  held: Map<number, Point>;
  /** How lit each pip was when the fixed window last reset; they fade out together. */
  fading: number[];
  /** 1 at a reset, easing to 0. */
  resetFade: number;
  windowCount: number;
  clockMs: number;
}

/** Fresh visuals for a limiter that has seen nothing yet. */
export function createLimiterVisuals(tokens: number): LimiterVisuals {
  return {
    pips: Array.from({ length: MAX_LIMIT }, () => 0),
    tokens,
    serverLoad: 0,
    held: new Map(),
    fading: Array.from({ length: MAX_LIMIT }, () => 0),
    resetFade: 0,
    windowCount: 0,
    clockMs: 0,
  };
}

/** Center of place `index` in a bucket, counting from the bottom row up. */
export function bucketPlace(index: number): Point {
  const row = Math.floor(index / BUCKET_COLUMNS);
  const column = index % BUCKET_COLUMNS;
  return {
    x: PANEL_MID + (column - (BUCKET_COLUMNS - 1) / 2) * BUCKET_CELL,
    y: BUCKET.bottom - 11 - row * BUCKET_CELL,
  };
}

/** How many pips are lit right now: the window's count, or the requests in the last second. */
function litPips(snapshot: LimiterSnapshot): number {
  return snapshot.algorithm === 'fixed-window'
    ? snapshot.windowCount
    : snapshot.slidingTimes.length;
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateLimiterVisuals(
  visuals: LimiterVisuals,
  snapshot: LimiterSnapshot,
  frameMs: number,
): void {
  visuals.clockMs += frameMs;
  visuals.serverLoad = easeToward(visuals.serverLoad, snapshot.serverLoad, frameMs, LOAD_EASE_MS);
  visuals.tokens = easeToward(visuals.tokens, snapshot.tokens, frameMs, EASE_MS / 2);

  // A fixed window dropping its count is a reset: the old pips fade together.
  if (snapshot.algorithm === 'fixed-window' && snapshot.windowCount < visuals.windowCount) {
    visuals.fading = visuals.pips.slice();
    visuals.pips = visuals.pips.map(() => 0);
    visuals.resetFade = 1;
  }
  visuals.windowCount = snapshot.windowCount;
  visuals.resetFade = Math.max(0, visuals.resetFade - frameMs / RESET_FADE_MS);
  const lit = litPips(snapshot);
  visuals.pips = visuals.pips.map((level, index) =>
    easeToward(level, index < lit ? 1 : 0, frameMs, index < lit ? EASE_MS / 2 : EASE_MS),
  );

  const seen = new Set<number>();
  for (const packet of snapshot.packets) {
    if (packet.stage !== 'held') continue;
    seen.add(packet.id);
    const target = bucketPlace(packet.place);
    const at = visuals.held.get(packet.id);
    if (!at) {
      // A new arrival drops in from the bucket's rim.
      visuals.held.set(packet.id, { x: target.x, y: BUCKET.top });
      continue;
    }
    at.x = easeToward(at.x, target.x, frameMs, HELD_EASE_MS);
    at.y = easeToward(at.y, target.y, frameMs, HELD_EASE_MS);
  }
  for (const id of visuals.held.keys()) if (!seen.has(id)) visuals.held.delete(id);
}

/** Everything one frame needs. */
export interface LimiterFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: LimiterSnapshot;
  current: LimiterSnapshot;
  alpha: number;
  visuals: LimiterVisuals;
  palette: RenderPalette;
  /** Flying packets, drips and pulsing; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the rate limiter scene. */
export function drawLimiterScene(frame: LimiterFrame): void {
  const { ctx, width, height, palette, visuals, animate, current } = frame;
  const { scale, offsetX, offsetY } = fitScene(
    width,
    height,
    LIMITER_SCENE_WIDTH,
    LIMITER_SCENE_HEIGHT,
  );
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  drawLink(ctx, linkCurve(CLIENT, PANEL_IN), palette.line);
  drawLink(ctx, linkCurve(PANEL_OUT, SERVER), palette.line);
  drawPanel(frame);
  if (animate) drawPackets(frame);

  const { clockMs } = visuals;
  drawNode(ctx, { at: CLIENT, color: palette.request, palette, clockMs, animate });
  drawServer(frame);
  drawLabels(ctx, palette, current);
  drawTimeline(frame);
  ctx.restore();
}

function drawPanel(frame: LimiterFrame): void {
  const { ctx, palette, current } = frame;
  ctx.fillStyle = palette.raised;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.roundRect(PANEL.x, PANEL.y, PANEL.width, PANEL.height, PANEL.radius);
  ctx.fill();
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = palette.balancer;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.fillText('rate limiter', PANEL.x + 14, TITLE_Y);
  ctx.textAlign = 'right';
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.balancer;
  ctx.fillText(ALGORITHM_LABELS[current.algorithm], PANEL.x + PANEL.width - 14, TITLE_Y);

  switch (current.algorithm) {
    case 'fixed-window':
    case 'sliding-window':
      drawPips(frame);
      break;
    case 'token-bucket':
      drawTokenBucket(frame);
      break;
    case 'leaky-bucket':
      drawLeakyBucket(frame);
      break;
  }

  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.mist;
  ctx.fillText(caption(current), PANEL_MID, CAPTION_Y);
}

/** One line under the limiter's insides saying what they mean right now. */
export function caption(snapshot: LimiterSnapshot): string {
  const { limit } = snapshot;
  switch (snapshot.algorithm) {
    case 'fixed-window': {
      const left = Math.max(0, 1 - snapshot.windowProgress);
      return `${snapshot.windowCount} of ${limit} this window, resets in ${left.toFixed(1)} s`;
    }
    case 'sliding-window':
      return `${snapshot.slidingTimes.length} of ${limit} in the last second`;
    case 'token-bucket':
      return `${Math.floor(snapshot.tokens)} of ${snapshot.burst} tokens, +${limit} a second`;
    case 'leaky-bucket':
      return `${snapshot.held} of ${snapshot.burst} waiting, out at ${limit} a second`;
  }
}

/** Where pip `index` of `count` sits: one row of up to ten, or two. */
function pipCenter(index: number, count: number): Point {
  const rows = count > PIP.perRow ? 2 : 1;
  const perRow = Math.ceil(count / rows);
  const row = Math.floor(index / perRow);
  const column = index % perRow;
  const rowWidth = perRow * PIP.width + (perRow - 1) * PIP.gap;
  const blockHeight = rows * PIP.height + (rows - 1) * PIP.rowGap;
  return {
    x: PANEL_MID - rowWidth / 2 + PIP.width / 2 + column * (PIP.width + PIP.gap),
    y: LANE_Y - 4 - blockHeight / 2 + PIP.height / 2 + row * (PIP.height + PIP.rowGap),
  };
}

/**
 * The window's pips. A lit pip is a request counted against the limit. In
 * a sliding window each one drains as its request ages toward a second old.
 */
function drawPips({ ctx, palette, current, previous, alpha, visuals }: LimiterFrame): void {
  const { limit, algorithm } = current;
  const sliding = algorithm === 'sliding-window';
  const nowMs = lerp(previous.timeMs, current.timeMs, alpha);
  const full = litPips(current) >= limit;
  for (let index = 0; index < limit; index += 1) {
    const at = pipCenter(index, limit);
    const left = at.x - PIP.width / 2;
    const top = at.y - PIP.height / 2;
    ctx.beginPath();
    ctx.roundRect(left, top, PIP.width, PIP.height, PIP.radius);
    ctx.strokeStyle = palette.line;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1;
    ctx.stroke();

    // A reset fades the old window's pips out together while the new window's light up.
    const level = Math.max(
      visuals.pips[index] ?? 0,
      (visuals.fading[index] ?? 0) * visuals.resetFade,
    );
    if (level > 0.01) {
      const time = current.slidingTimes[index];
      const share =
        sliding && time !== undefined ? clamp01(1 - (nowMs - time) / LIMIT_WINDOW_MS) : 1;
      const fillHeight = PIP.height * share;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(left, top, PIP.width, PIP.height, PIP.radius);
      ctx.clip();
      ctx.globalAlpha = level * (full ? 0.95 : 0.8);
      ctx.fillStyle = full ? palette.warm : palette.balancer;
      ctx.fillRect(left, top + PIP.height - fillHeight, PIP.width, fillHeight);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
  if (!sliding) drawWindowBar(ctx, palette, current.windowProgress);
}

/** How far through the fixed window we are, as a bar that empties on the second. */
function drawWindowBar(ctx: CanvasRenderingContext2D, palette: RenderPalette, progress: number) {
  const left = PANEL_MID - WINDOW_BAR.width / 2;
  ctx.lineCap = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = palette.line;
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.moveTo(left, WINDOW_BAR.y);
  ctx.lineTo(left + WINDOW_BAR.width, WINDOW_BAR.y);
  ctx.stroke();
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = palette.balancer;
  ctx.beginPath();
  ctx.moveTo(left, WINDOW_BAR.y);
  ctx.lineTo(left + WINDOW_BAR.width * clamp01(progress), WINDOW_BAR.y);
  ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 1;
}

function bucketPath(ctx: CanvasRenderingContext2D, hole: boolean): void {
  const topHalf = BUCKET.topWidth / 2;
  const bottomHalf = BUCKET.bottomWidth / 2;
  const holeHalf = hole ? 5 : 0;
  ctx.beginPath();
  ctx.moveTo(PANEL_MID - topHalf, BUCKET.top);
  ctx.lineTo(PANEL_MID - bottomHalf, BUCKET.bottom - 8);
  ctx.quadraticCurveTo(
    PANEL_MID - bottomHalf,
    BUCKET.bottom,
    PANEL_MID - bottomHalf + 8,
    BUCKET.bottom,
  );
  ctx.lineTo(PANEL_MID - holeHalf, BUCKET.bottom);
  if (hole) ctx.moveTo(PANEL_MID + holeHalf, BUCKET.bottom);
  ctx.lineTo(PANEL_MID + bottomHalf - 8, BUCKET.bottom);
  ctx.quadraticCurveTo(
    PANEL_MID + bottomHalf,
    BUCKET.bottom,
    PANEL_MID + bottomHalf,
    BUCKET.bottom - 8,
  );
  ctx.lineTo(PANEL_MID + topHalf, BUCKET.top);
}

function strokeBucket(ctx: CanvasRenderingContext2D, palette: RenderPalette, hole: boolean) {
  ctx.strokeStyle = palette.ink;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  bucketPath(ctx, hole);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Faint rings for the places a bucket has, so its size reads even when empty. */
function drawPlaces(ctx: CanvasRenderingContext2D, palette: RenderPalette, count: number) {
  ctx.strokeStyle = palette.line;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1;
  for (let index = 0; index < count; index += 1) {
    const at = bucketPlace(index);
    ctx.beginPath();
    ctx.arc(at.x, at.y, COIN_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Saved tokens as coins stacked from the bottom; a tap drips new ones in. */
function drawTokenBucket({ ctx, palette, current, visuals, animate }: LimiterFrame): void {
  drawPlaces(ctx, palette, current.burst);
  const tokens = Math.min(visuals.tokens, current.burst);
  const whole = Math.floor(tokens);
  for (let index = 0; index < Math.ceil(tokens); index += 1) {
    const at = bucketPlace(index);
    // The coin still being earned grows in, rather than blinking on when it's whole.
    const grown = index < whole ? 1 : tokens - whole;
    ctx.globalAlpha = 0.35 + 0.6 * grown;
    ctx.fillStyle = palette.warm;
    ctx.beginPath();
    ctx.arc(at.x, at.y, COIN_RADIUS * (0.4 + 0.6 * settleEase(grown)), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  strokeBucket(ctx, palette, false);

  // The tap: a drop falls once per token earned, only while there's room.
  ctx.fillStyle = palette.warm;
  ctx.beginPath();
  ctx.roundRect(TAP.x - 7, TAP.y - 6, 14, 5, 2);
  ctx.fill();
  if (animate && tokens < current.burst - 0.02) {
    const fall = tokens - whole;
    const y = lerp(TAP.y, bucketPlace(whole).y, settleEase(fall));
    ctx.globalAlpha = 1 - fall * 0.6;
    ctx.beginPath();
    ctx.arc(TAP.x, y, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

/** Waiting requests sit in the bucket and drip out of the hole one at a time. */
function drawLeakyBucket({ ctx, palette, current, visuals }: LimiterFrame): void {
  drawPlaces(ctx, palette, current.burst);
  ctx.fillStyle = palette.request;
  ctx.shadowColor = palette.request;
  ctx.shadowBlur = 6;
  for (const at of visuals.held.values()) {
    ctx.beginPath();
    ctx.arc(at.x, at.y, PACKET_RADIUS * 1.15, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  strokeBucket(ctx, palette, true);
}

/** Where a forwarded request leaves the panel: the bucket's hole for the leaky bucket. */
function forwardFrom(algorithm: LimiterAlgorithm): Point {
  return algorithm === 'leaky-bucket' ? HOLE : PANEL_OUT;
}

function drawPackets({ ctx, previous, current, alpha, palette }: LimiterFrame): void {
  const before = packetsById(previous.packets);
  const forward = linkCurve(forwardFrom(current.algorithm), SERVER);
  const ingress = linkCurve(CLIENT, PANEL_IN);
  for (const packet of current.packets) {
    const progress = blendProgress(before.get(packet.id), packet, alpha);
    const size = packet.source === 'steady' ? 1 : BURST_SIZE;
    switch (packet.stage) {
      case 'ingress':
        drawTravelling(ctx, ingress, progress, palette.request, size);
        break;
      case 'forward':
        drawTravelling(ctx, forward, progress, palette.request, size);
        break;
      case 'done':
        drawBurst(ctx, SERVER, NODE_RADIUS, progress, palette.served);
        break;
      case 'rejected':
        drawRejected(ctx, packet, progress, palette);
        break;
      case 'dropped':
        drawFall(ctx, SERVER, NODE_RADIUS, packet.id, progress, palette.dropped);
        break;
      case 'held':
      case 'server':
        break;
    }
  }
}

/** A turned-away request bounces back a little from the limiter's door and fades. */
function drawRejected(
  ctx: CanvasRenderingContext2D,
  packet: LimiterPacket,
  progress: number,
  palette: RenderPalette,
): void {
  drawFall(
    ctx,
    { x: PANEL_IN.x - 10, y: PANEL_IN.y - 24 },
    0,
    packet.id,
    progress,
    palette.dropped,
  );
}

function drawServer({ ctx, palette, visuals, animate }: LimiterFrame): void {
  const { serverLoad, clockMs } = visuals;
  if (serverLoad > WARM_LEVEL) {
    const urgency = (serverLoad - WARM_LEVEL) / (1 - WARM_LEVEL);
    const pulseHz = GLOW_PULSE_HZ.calm + (GLOW_PULSE_HZ.frantic - GLOW_PULSE_HZ.calm) * urgency;
    drawLoadGlow(
      ctx,
      SERVER,
      levelColor(serverLoad, palette),
      (serverLoad - WARM_LEVEL) * 0.8,
      clockMs,
      animate ? pulseHz : 0,
    );
  }
  drawNode(ctx, { at: SERVER, color: palette.served, palette, clockMs, phase: 0.9, animate });
  drawQueue(ctx, {
    at: { x: SERVER.x - 3.5, y: SERVER.y + NODE_RADIUS + 24 },
    level: serverLoad,
    height: 30,
    palette,
    clockMs,
    animate,
  });
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  palette: RenderPalette,
  current: LimiterSnapshot,
) {
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.mist;
  ctx.fillText('clients', CLIENT.x, CLIENT.y + NODE_RADIUS + 17);
  ctx.fillText('server', SERVER.x, SERVER.y + NODE_RADIUS + 17);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillText(
    `handles ${Math.round(current.serverCapacity)}/s`,
    SERVER.x,
    SERVER.y - NODE_RADIUS - 10,
  );
  if (current.spiky) {
    ctx.fillStyle = palette.warm;
    ctx.fillText('spiky traffic', CLIENT.x, CLIENT.y - NODE_RADIUS - 10);
  }
}

/** Every decision of the last few seconds on two lanes, with the busiest second marked. */
function drawTimeline({ ctx, palette, previous, current, alpha }: LimiterFrame): void {
  const nowMs = lerp(previous.timeMs, current.timeMs, alpha);
  const { x } = TIMELINE;
  const right = x + TIMELINE.width;
  const plotX = x + LANE_GUTTER;
  const width = right - plotX;
  const xAt = (timeMs: number) => right - ((nowMs - timeMs) / DECISION_HISTORY_MS) * width;

  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.fillText('every request, last 5 seconds', x, TIMELINE.y - 8);

  const busiest = busiestSecond(current.decisions);
  const span = busiestSpan(current, busiest);
  const over = busiest > current.limit;
  ctx.textAlign = 'right';
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = over ? palette.dropped : palette.mist;
  ctx.fillText(`busiest second: ${busiest} let through`, right, TIMELINE.y - 8);

  // Lane rails.
  ctx.strokeStyle = palette.line;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1;
  for (const y of [ALLOWED_LANE, REJECTED_LANE]) {
    ctx.beginPath();
    ctx.moveTo(plotX, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }

  // A fixed window's edges, where its count starts over.
  if (current.algorithm === 'fixed-window') {
    ctx.setLineDash([2, 3]);
    ctx.globalAlpha = 0.55;
    const first = Math.ceil((nowMs - DECISION_HISTORY_MS) / LIMIT_WINDOW_MS) * LIMIT_WINDOW_MS;
    for (let edge = first; edge <= nowMs; edge += LIMIT_WINDOW_MS) {
      ctx.beginPath();
      ctx.moveTo(xAt(edge), TIMELINE.y + 4);
      ctx.lineTo(xAt(edge), TIMELINE.y + TIMELINE.height - 4);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  if (span) {
    const from = Math.max(xAt(span.fromMs), plotX);
    const to = Math.min(xAt(span.fromMs + LIMIT_WINDOW_MS), right);
    ctx.globalAlpha = over ? 0.2 : 0.1;
    ctx.fillStyle = over ? palette.dropped : palette.balancer;
    ctx.beginPath();
    ctx.roundRect(from, ALLOWED_LANE - 9, Math.max(to - from, 0), 18, 6);
    ctx.fill();
  }

  for (const decision of current.decisions) {
    const dotX = xAt(decision.atMs);
    if (dotX < plotX) continue;
    // Old decisions fade as they near the left edge.
    ctx.globalAlpha = 0.25 + 0.75 * clamp01((dotX - plotX) / (width * 0.25));
    ctx.fillStyle = decision.allowed ? palette.served : palette.dropped;
    ctx.beginPath();
    ctx.arc(dotX, decision.allowed ? ALLOWED_LANE : REJECTED_LANE, TIMELINE_DOT, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.mist;
  ctx.fillText('let through', x, ALLOWED_LANE + 3);
  ctx.fillText('turned away', x, REJECTED_LANE + 3);
}

/**
 * Where the most recent busiest second starts, for its band, or null with
 * nothing let through.
 */
function busiestSpan(snapshot: LimiterSnapshot, busiest: number): { fromMs: number } | null {
  if (busiest === 0) return null;
  const times = snapshot.decisions.filter((d) => d.allowed).map((d) => d.atMs);
  let fromMs: number | null = null;
  for (let first = 0; first + busiest - 1 < times.length; first += 1) {
    const start = times[first] as number;
    if ((times[first + busiest - 1] as number) - start < LIMIT_WINDOW_MS) fromMs = start;
  }
  return fromMs === null ? null : { fromMs };
}
