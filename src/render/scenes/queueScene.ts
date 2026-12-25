/**
 * Drawing for the queues lesson. A producer on the left, the queue in the
 * middle, up to six consumers on the right, and the length of the line over
 * time along the bottom. Laid out in a fixed 400 x 310 design space and
 * scaled to fit, like the other scenes.
 *
 * The queue is a line you can see: messages enter at the producer's side and
 * snake down to the exit at the bottom right, everyone shuffling forward one
 * place when a consumer takes the next. Messages warm from blue to amber to
 * red the longer they wait, so a line that moves too slowly looks it.
 *
 * Each policy shows its price in place: a kept-everything queue fills the
 * panel until memory runs out and the panel cracks, a dropping queue lets
 * messages fall at its shut door, and a blocking one shuts the door and
 * piles the held messages up over the paused producer.
 */
import { drawChart } from '../chart';
import { chartScroll } from '../chartClock';
import {
  clamp01,
  easeToward,
  fitScene,
  linkCurve,
  settleEase,
  strokeCurve,
  type Curve,
  type Point,
} from '../geometry';
import { drawLink } from '../link';
import { drawCrack, drawNode, NODE_RADIUS } from '../node';
import {
  blendProgress,
  drawBurst,
  drawFall,
  drawTravelling,
  packetsById,
  PACKET_RADIUS,
} from '../packet';
import type { RenderPalette } from '../palette';
import { niceCeiling, type Series } from '../series';
import {
  expectedWaitMs,
  MAX_CONSUMERS,
  QUEUE_TICK_MS,
  type QueueMessage,
  type QueuePolicy,
  type QueueSnapshot,
} from '../../sim/models/workQueue';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const QUEUE_SCENE_WIDTH = 400;
export const QUEUE_SCENE_HEIGHT = 310;

/** The queue's panel. */
const PANEL = { x: 82, y: 28, width: 218, height: 166, radius: 18 };
const PANEL_MID = PANEL.x + PANEL.width / 2;
const TITLE_Y = PANEL.y + 19;
const CAPTION_Y = PANEL.y + PANEL.height - 11;

/** Places in line: twelve to a row, snaking up from the exit at the bottom right. */
const SEAT = { perRow: 12, gap: 16.4, right: PANEL.x + PANEL.width - 19, bottom: 160 };
const SEAT_RADIUS = 5.4;

const PRODUCER: Point = { x: 32, y: 110 };
const DOOR: Point = { x: PANEL.x, y: PRODUCER.y };
const EXIT: Point = { x: PANEL.x + PANEL.width, y: SEAT.bottom };
const CONSUMER = { x: 366, top: 36, gap: 29, radius: 10 };

/** Messages held over a blocked producer: shown up to this many, then just counted. */
const HELD = { perRow: 4, rows: 3, gap: 9.5 };
/** Share of a consumer's work time spent carrying the message over. */
const HANDOFF_SHARE = 0.3;

const CHART = { x: 24, y: 232, width: 352, height: 60 };
/** The chart never zooms in past this, so a quiet queue reads as quiet. */
const CHART_MIN_TOP = 10;

/** Waits at which a message has fully turned amber, then red. */
const AMBER_WAIT_MS = 2000;
const RED_WAIT_MS = 5000;

/** How much the shared node crack is stretched to span the panel. */
const CRACK_SCALE = 4;
/**
 * Share of recent time a producer must have been paused to be shown as held
 * back. A busy one pauses and resumes many times a second, so its label and
 * color follow this steady number instead of flickering with every pause.
 */
const HELD_BACK_SHARE = 0.08;

const SEAT_EASE_MS = 110;
const FADE_EASE_MS = 220;
/** The door moves slower than that, so quick pauses leave it resting half shut. */
const DOOR_EASE_MS = 480;
const CHART_EASE_MS = 400;
const LABEL_FONT = '500 11px "Figtree Variable", system-ui, sans-serif';
const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';

/** Plain names for the policies, as the panel shows them. */
export const POLICY_LABELS: Record<QueuePolicy, string> = {
  keep: 'keeps everything',
  drop: 'drops when full',
  block: 'blocks when full',
};

/** Values that ease toward the sim each frame instead of jumping. */
export interface QueueVisuals {
  /** Where each message in line is drawn, eased toward its place. */
  seats: Map<number, Point>;
  /** How present each consumer is, 0 to 1. */
  consumers: number[];
  /** How far the door is shut, 0 to 1. */
  shut: number;
  /** How broken the broker looks, 0 to 1. */
  broken: number;
  /** How visible the places of a bounded queue are, 0 to 1. */
  bounded: number;
  chartTop: number;
  clockMs: number;
}

/** Fresh visuals for a queue with `consumers` running. */
export function createQueueVisuals(consumers: number): QueueVisuals {
  return {
    seats: new Map(),
    consumers: Array.from({ length: MAX_CONSUMERS }, (_, index) => (index < consumers ? 1 : 0)),
    shut: 0,
    broken: 0,
    bounded: 0,
    chartTop: CHART_MIN_TOP,
    clockMs: 0,
  };
}

/** Center of place `index` in line. Rows alternate direction, so the line stays unbroken. */
export function seatAt(index: number): Point {
  const row = Math.floor(index / SEAT.perRow);
  const along = index % SEAT.perRow;
  const fromRight = row % 2 === 0 ? along : SEAT.perRow - 1 - along;
  return { x: SEAT.right - fromRight * SEAT.gap, y: SEAT.bottom - row * SEAT.gap };
}

function consumerAt(index: number): Point {
  return { x: CONSUMER.x, y: CONSUMER.top + index * CONSUMER.gap };
}

/** Whether back-pressure is noticeably slowing the producer. */
export const isHeldBack = (snapshot: QueueSnapshot) =>
  snapshot.policy === 'block' && snapshot.pausedShare >= HELD_BACK_SHARE;

const isFull = (snapshot: QueueSnapshot) =>
  snapshot.policy !== 'keep' && snapshot.waiting >= snapshot.capacity;

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateQueueVisuals(
  visuals: QueueVisuals,
  snapshot: QueueSnapshot,
  waiting: Series,
  frameMs: number,
): void {
  visuals.clockMs += frameMs;
  const ease = (from: number, to: number) => easeToward(from, to, frameMs, FADE_EASE_MS);
  const shut = isFull(snapshot) || snapshot.blocked ? 1 : 0;
  visuals.shut = easeToward(visuals.shut, shut, frameMs, DOOR_EASE_MS);
  visuals.broken = ease(visuals.broken, snapshot.restartInMs > 0 ? 1 : 0);
  visuals.bounded = ease(visuals.bounded, snapshot.policy === 'keep' ? 0 : 1);
  visuals.consumers = visuals.consumers.map((level, index) =>
    ease(level, index < snapshot.consumers ? 1 : 0),
  );
  const top = niceCeiling(Math.max(waiting.max(), CHART_MIN_TOP));
  visuals.chartTop = easeToward(visuals.chartTop, top, frameMs, CHART_EASE_MS);

  const seen = new Set<number>();
  for (const message of snapshot.messages) {
    // Messages lost in a crash fall from wherever they stood.
    if (message.stage === 'lost') seen.add(message.id);
    if (message.stage !== 'waiting') continue;
    seen.add(message.id);
    const target = seatAt(message.place);
    const at = visuals.seats.get(message.id);
    if (!at) {
      visuals.seats.set(message.id, { ...DOOR });
      continue;
    }
    at.x = easeToward(at.x, target.x, frameMs, SEAT_EASE_MS);
    at.y = easeToward(at.y, target.y, frameMs, SEAT_EASE_MS);
  }
  for (const id of visuals.seats.keys()) if (!seen.has(id)) visuals.seats.delete(id);
}

/** Everything one frame needs. */
export interface QueueFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: QueueSnapshot;
  current: QueueSnapshot;
  alpha: number;
  visuals: QueueVisuals;
  waiting: Series;
  palette: RenderPalette;
  /** Flying messages and breathing nodes; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the queue scene. */
export function drawQueueScene(frame: QueueFrame): void {
  const { ctx, width, height, palette, visuals, animate, current } = frame;
  const { scale, offsetX, offsetY } = fitScene(
    width,
    height,
    QUEUE_SCENE_WIDTH,
    QUEUE_SCENE_HEIGHT,
  );
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  drawLink(ctx, linkCurve(PRODUCER, DOOR), palette.line);
  visuals.consumers.forEach((level, index) => {
    if (level < 0.01) return;
    // Links to let-go consumers fade out entirely, unlike links to dead nodes.
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = level;
    strokeCurve(ctx, linkCurve(EXIT, consumerAt(index)));
    ctx.globalAlpha = 1;
  });
  drawPanel(frame);
  drawConsumers(frame);
  if (animate) drawMoving(frame);

  drawNode(ctx, {
    at: PRODUCER,
    color: isHeldBack(current) ? palette.warm : palette.request,
    palette,
    clockMs: visuals.clockMs,
    animate,
  });
  drawHeld(frame);
  drawLabels(frame);
  drawLineChart(frame);
  ctx.restore();
}

function drawPanel(frame: QueueFrame): void {
  const { ctx, palette, current, visuals } = frame;
  ctx.fillStyle = palette.raised;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.roundRect(PANEL.x, PANEL.y, PANEL.width, PANEL.height, PANEL.radius);
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = palette.balancer;
  ctx.globalAlpha = 0.45 * (1 - visuals.broken);
  ctx.stroke();
  ctx.strokeStyle = palette.dropped;
  ctx.globalAlpha = 0.8 * visuals.broken;
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.fillText('queue', PANEL.x + 14, TITLE_Y);
  ctx.textAlign = 'right';
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.balancer;
  ctx.fillText(POLICY_LABELS[current.policy], PANEL.x + PANEL.width - 14, TITLE_Y);

  drawPlaces(frame);
  drawLine(frame);
  drawDoor(frame);
  if (visuals.broken > 0.02) {
    // The shared crack is sized for a node; stretch it to span the panel.
    ctx.save();
    ctx.translate(PANEL_MID, PANEL.y + PANEL.height / 2 + 4);
    ctx.scale(CRACK_SCALE, CRACK_SCALE);
    drawCrack(ctx, { x: 0, y: 0 }, visuals.broken, palette.dropped, 1.8 / CRACK_SCALE);
    ctx.restore();
  }

  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = current.restartInMs > 0 ? palette.dropped : palette.mist;
  ctx.fillText(caption(current), PANEL_MID, CAPTION_Y);
}

/** One line under the messages saying how full the queue is. */
export function caption(snapshot: QueueSnapshot): string {
  const { waiting, capacity, memoryLimit, policy, restartInMs } = snapshot;
  if (restartInMs > 0) return `out of memory, back in ${(restartInMs / 1000).toFixed(1)} s`;
  if (policy === 'keep') return `${waiting} waiting, memory for ${memoryLimit}`;
  if (isFull(snapshot)) return `full: ${waiting} of ${capacity}`;
  // Under back-pressure, messages on their way have already claimed a place.
  const onTheWay = snapshot.messages.filter((message) => message.stage === 'sending').length;
  const coming = policy === 'block' && onTheWay > 0 ? `, ${onTheWay} on the way` : '';
  return `${waiting} of ${capacity} waiting${coming}`;
}

/** Faint rings for the places a bounded queue has, so its size reads even when empty. */
function drawPlaces({ ctx, palette, current, visuals }: QueueFrame): void {
  if (visuals.bounded < 0.02) return;
  ctx.strokeStyle = palette.line;
  ctx.globalAlpha = 0.5 * visuals.bounded;
  ctx.lineWidth = 1;
  for (let index = 0; index < current.capacity; index += 1) {
    const at = seatAt(index);
    ctx.beginPath();
    ctx.arc(at.x, at.y, SEAT_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Paints a filled dot that has warmed for `waitedMs`. */
function drawWaiting(
  ctx: CanvasRenderingContext2D,
  at: Point,
  waitedMs: number,
  palette: RenderPalette,
  opacity = 1,
): void {
  const amber = clamp01(waitedMs / AMBER_WAIT_MS);
  const red = clamp01((waitedMs - AMBER_WAIT_MS) / (RED_WAIT_MS - AMBER_WAIT_MS));
  ctx.beginPath();
  ctx.arc(at.x, at.y, SEAT_RADIUS * 0.82, 0, Math.PI * 2);
  // Canvas can't blend two theme colors directly, so later ones fade in on top.
  for (const [color, strength] of [
    [palette.request, 1],
    [palette.warm, amber],
    [palette.dropped, red],
  ] as const) {
    if (strength <= 0) continue;
    ctx.globalAlpha = strength * opacity;
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawLine({ ctx, palette, current, visuals, animate }: QueueFrame): void {
  for (const message of current.messages) {
    const at = visuals.seats.get(message.id);
    if (!at) continue;
    if (message.stage === 'waiting') drawWaiting(ctx, at, message.waitedMs, palette);
    else if (message.stage === 'lost' && animate) {
      drawFall(ctx, at, 0, message.id, message.progress, palette.dropped);
    }
  }
}

/** A bar that slides across the way in while the queue takes nothing more. */
function drawDoor({ ctx, palette, current, visuals }: QueueFrame): void {
  if (visuals.shut < 0.02) return;
  const half = 15 * settleEase(visuals.shut);
  ctx.strokeStyle = current.policy === 'block' ? palette.warm : palette.dropped;
  ctx.globalAlpha = visuals.shut;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(DOOR.x, DOOR.y - half);
  ctx.lineTo(DOOR.x, DOOR.y + half);
  ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 1;
}

/** Progress through the actual work, after the message has been carried over. */
const workShare = (progress: number) => clamp01((progress - HANDOFF_SHARE) / (1 - HANDOFF_SHARE));

function drawConsumers({ ctx, palette, previous, current, alpha, visuals, animate }: QueueFrame) {
  const before = packetsById(previous.messages);
  const busy = new Map<number, number>();
  for (const message of current.messages) {
    if (message.stage !== 'working') continue;
    busy.set(message.consumer, workShare(blendProgress(before.get(message.id), message, alpha)));
  }
  visuals.consumers.forEach((level, index) => {
    const share = busy.get(index);
    // One that was let go stays visible until it has finished its message.
    const presence = share === undefined ? level : Math.max(level, 0.6);
    if (presence < 0.02) return;
    const at = consumerAt(index);
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.scale(0.6 + 0.4 * presence, 0.6 + 0.4 * presence);
    ctx.translate(-at.x, -at.y);
    if (level > 0.5 || share !== undefined) {
      drawNode(ctx, {
        at,
        color: palette.served,
        palette,
        life: presence,
        radius: CONSUMER.radius,
        clockMs: visuals.clockMs,
        phase: index * 0.35,
        animate,
      });
    }
    if (share) {
      ctx.strokeStyle = current.slow ? palette.warm : palette.served;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(at.x, at.y, CONSUMER.radius, -Math.PI / 2, (share * 2 - 0.5) * Math.PI);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    ctx.restore();
  });
}

/** Messages on the move: to the queue, over to a consumer, finished or dropped. */
function drawMoving({ ctx, previous, current, alpha, palette }: QueueFrame): void {
  const before = packetsById(previous.messages);
  const ingress = linkCurve(PRODUCER, DOOR);
  for (const message of current.messages) {
    const progress = blendProgress(before.get(message.id), message, alpha);
    switch (message.stage) {
      case 'sending':
        drawTravelling(ctx, ingress, progress, palette.request);
        break;
      case 'working':
        if (progress < HANDOFF_SHARE) {
          drawTravelling(ctx, handoff(message), progress / HANDOFF_SHARE, palette.request);
        }
        break;
      case 'done':
        drawBurst(ctx, consumerAt(message.consumer), CONSUMER.radius, progress, palette.served);
        break;
      case 'dropped':
        drawFall(ctx, { x: DOOR.x - 9, y: DOOR.y + 4 }, 0, message.id, progress, palette.dropped);
        break;
      case 'waiting':
      case 'lost':
        break;
    }
  }
}

/** From the front of the line to the consumer that took the message. */
const handoff = (message: QueueMessage): Curve =>
  linkCurve(seatAt(0), consumerAt(message.consumer));

/** Messages a paused producer is holding, stacked above it. */
function drawHeld({ ctx, palette, current }: QueueFrame): void {
  if (!current.blocked) return;
  const shown = Math.min(current.outbox, HELD.perRow * HELD.rows);
  ctx.fillStyle = palette.request;
  for (let index = 0; index < shown; index += 1) {
    const row = Math.floor(index / HELD.perRow);
    const inRow = Math.min(shown - row * HELD.perRow, HELD.perRow);
    const column = index % HELD.perRow;
    ctx.globalAlpha = 0.9 - row * 0.2;
    ctx.beginPath();
    ctx.arc(
      PRODUCER.x + (column - (inRow - 1) / 2) * HELD.gap,
      PRODUCER.y - NODE_RADIUS - 10 - row * HELD.gap,
      PACKET_RADIUS,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawLabels({ ctx, palette, current }: QueueFrame): void {
  ctx.textAlign = 'center';
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText('producer', PRODUCER.x, PRODUCER.y + NODE_RADIUS + 17);
  ctx.font = readableFont(ctx, SMALL_FONT);
  if (isHeldBack(current)) {
    ctx.fillStyle = palette.warm;
    ctx.fillText(
      `paused ${Math.round(current.pausedShare * 100)}%`,
      PRODUCER.x,
      PRODUCER.y + NODE_RADIUS + 30,
    );
  } else {
    ctx.fillText(`sends ${current.traffic}/s`, PRODUCER.x, PRODUCER.y + NODE_RADIUS + 30);
  }
  ctx.fillStyle = current.slow ? palette.warm : palette.mist;
  ctx.textAlign = 'right';
  ctx.fillText(
    `consumers finish ${formatRate(current.drainRate)}/s`,
    CHART.x + CHART.width,
    PANEL.y - 11,
  );
}

const formatRate = (rate: number) => (Number.isInteger(rate) ? String(rate) : rate.toFixed(1));

/** Little's law with the live numbers in it, for the chart's header. */
export function littlesLaw({ waiting, drainRate }: QueueSnapshot): string {
  const seconds = expectedWaitMs(waiting, drainRate) / 1000;
  return `${waiting} waiting ÷ ${formatRate(drainRate)} a second = ${seconds.toFixed(1)} s wait`;
}

/** The line's length over the last fifteen seconds, under the sum that makes it a wait. */
function drawLineChart({ ctx, palette, current, alpha, visuals, waiting }: QueueFrame): void {
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.fillText('in line, last 15 seconds', CHART.x, CHART.y - 10);
  ctx.textAlign = 'right';
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText(
    current.restartInMs > 0 ? 'everything in line was lost' : littlesLaw(current),
    CHART.x + CHART.width,
    CHART.y - 10,
  );
  drawChart(ctx, {
    rect: CHART,
    lines: [{ series: waiting, color: palette.balancer }],
    top: visuals.chartTop,
    scroll: chartScroll(current.timeMs, QUEUE_TICK_MS, alpha),
    palette,
    threshold:
      current.policy === 'keep'
        ? { value: current.memoryLimit, label: 'out of memory' }
        : { value: current.capacity, label: `full at ${current.capacity}` },
    format: (value) => String(Math.round(value)),
  });
}
