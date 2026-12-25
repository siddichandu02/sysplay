/**
 * Drawing for the Kafka delivery lesson. Laid out in a fixed 400 x 310
 * design space and scaled to fit, like the other scenes.
 *
 * It is a tape deck. Every partition is a tape running from right to left
 * under a read head that never moves, so payments still waiting are always
 * on the right and handled ones on the left. The bookmark is pinned to the
 * tape and travels with it. The stretch between pin and head is what the
 * lesson is about: behind the head it would be read again after a crash,
 * ahead of it it would be skipped. When a consumer is replaced, its tapes
 * wind back (or on) to the pin.
 *
 * Consumers stand at the left, with a link to each tape they play. Tapes
 * wear the color of their consumer, so a handover shows as links swinging
 * over and heads changing color.
 */
import {
  clamp01,
  easeToward,
  fitScene,
  lerp,
  linkCurve,
  strokeCurve,
  type Curve,
  type Point,
} from '../geometry';
import { drawCrack, drawNode } from '../node';
import { drawTravelling } from '../packet';
import { seriesColors, type RenderPalette } from '../palette';
import {
  CONSUMER_SLOTS,
  VIEW_AHEAD,
  type GroupConsumerView,
  type GroupPartitionView,
  type GroupSnapshot,
  type PaymentView,
} from '../../sim/models/consumerGroup';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const GROUP_SCENE_WIDTH = 400;
export const GROUP_SCENE_HEIGHT = 310;

const LEFT = 14;
const RIGHT = 386;

const LANES = { top: 66, pitch: 32, labelX: 99, linkX: 87, left: 110, right: 388 };
const HEAD_X = 252;
const HEAD = { width: 17, height: 21, radius: 6 };
const CARD = { width: 10.5, height: 13, radius: 3.5, pitch: 14 };
/** Cards dissolve over this distance at both ends of a tape. */
const EDGE = 16;
const PIN = { height: 11, width: 4.5 };

const CONSUMERS = { x: 37, top: 70, pitch: 50, radius: 13, labelY: 25 };
const HEAD_LABEL_Y = 249;
const LEGEND_Y = 289;

/** Share of the work at which the payment has reached the consumer. */
const FETCHED_AT = 0.55;

const TAPE_EASE_MS = 130;
const LINK_EASE_MS = 320;
const FADE_EASE_MS = 190;

const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const CARD_FONT = '700 8.5px "Figtree Variable", system-ui, sans-serif';
const TITLE_FONT = '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif';

interface CardVisual {
  payment: PaymentView;
  life: number;
  charged: number;
  twice: number;
  missed: number;
}

interface LaneVisual {
  /** Offset under the read head, followed smoothly; the whole tape moves with it. */
  head: number;
  saved: number;
  /** Where its link starts, so a new owner's link swings over. */
  from: Point;
  /** 1 while somebody is connected to it. */
  linked: number;
  paused: number;
  cards: Map<number, CardVisual>;
}

interface ConsumerVisual {
  life: number;
  /** 0 for a free place. */
  present: number;
  cracked: number;
  silent: number;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface GroupVisuals {
  lanes: LaneVisual[];
  consumers: ConsumerVisual[];
  /** How readable the line about what the group is doing is. */
  status: number;
  /** Said last, so it can fade out after the group has moved on. */
  statusText: readonly [string, string];
  clockMs: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createGroupVisuals(): GroupVisuals {
  return {
    lanes: [],
    consumers: Array.from({ length: CONSUMER_SLOTS }, () => ({
      life: 0,
      present: 0,
      cracked: 0,
      silent: 0,
    })),
    status: 0,
    statusText: ['', ''],
    clockMs: 0,
    first: true,
  };
}

/** Height of a partition's tape. */
export const laneY = (partition: number) => LANES.top + partition * LANES.pitch;
/** Where a consumer stands. */
export const consumerAt = (id: number): Point => ({
  x: CONSUMERS.x,
  y: CONSUMERS.top + id * CONSUMERS.pitch,
});
/** Where a place on the tape is, given the offset under the head. */
export const tapeX = (offset: number, head: number) => HEAD_X + (offset - head) * CARD.pitch;

/** Headline and detail about what the group is going through, or null when all is well. */
export function statusOf(snapshot: GroupSnapshot): readonly [string, string] | null {
  const { phase, consumers, partitions, timeoutMs } = snapshot;
  if (phase === 'handover') {
    const stopped = partitions.filter(({ paused }) => paused).length;
    return ['handing out partitions', `${stopped} of ${partitions.length} stand still`];
  }
  if (phase === 'silent') {
    const silent = consumers.find(({ silence, member }) => silence > 0 && member);
    if (!silent) return null;
    return [`consumer ${silent.id + 1} is silent`, `the group waits ${timeoutMs / 1000} s for it`];
  }
  return null;
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateGroupVisuals(
  visuals: GroupVisuals,
  snapshot: GroupSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  const fade = (from: number, to: number) => easeToward(from, to, ms, FADE_EASE_MS);
  const swing = (from: number, to: number) => easeToward(from, to, ms, LINK_EASE_MS);
  visuals.clockMs += frameMs;

  snapshot.partitions.forEach((partition, at) => {
    const { position, saved, owner, paused } = partition;
    const home = consumerAt(owner ?? 0);
    const lane = (visuals.lanes[at] ??= {
      head: position,
      saved,
      from: { ...home },
      linked: 0,
      paused: 0,
      cards: new Map(),
    });
    lane.head = easeToward(lane.head, position, ms, TAPE_EASE_MS);
    lane.saved = easeToward(lane.saved, saved, ms, TAPE_EASE_MS);
    // Without an owner the link fades where it was.
    if (owner !== null) lane.from.y = swing(lane.from.y, home.y);
    const state = owner === null ? 'off' : snapshot.consumers[owner]?.state;
    lane.linked = fade(lane.linked, state === 'up' || state === 'leaving' ? 1 : 0.25);
    lane.paused = fade(lane.paused, paused ? 1 : 0);
    updateCards(lane, partition, fade);
  });

  snapshot.consumers.forEach(({ id, state, silence }) => {
    const visual = visuals.consumers[id] as ConsumerVisual;
    visual.life = fade(visual.life, state === 'up' ? 1 : state === 'leaving' ? 0.6 : 0.2);
    visual.present = fade(visual.present, state === 'off' ? 0 : 1);
    visual.cracked = fade(visual.cracked, state === 'down' ? 1 : 0);
    visual.silent = fade(visual.silent, silence > 0 ? 1 : 0);
  });

  const status = statusOf(snapshot);
  if (status) visuals.statusText = status;
  visuals.status = fade(visuals.status, status ? 1 : 0);
  visuals.first = false;
}

function updateCards(
  lane: LaneVisual,
  { messages }: GroupPartitionView,
  fade: (from: number, to: number) => number,
): void {
  for (const payment of messages) {
    const { offset, charges, missed } = payment;
    const card = lane.cards.get(offset) ?? {
      payment,
      life: 0,
      charged: charges > 0 ? 1 : 0,
      twice: charges > 1 ? 1 : 0,
      missed: missed ? 1 : 0,
    };
    card.payment = payment;
    card.life = fade(card.life, 1);
    card.charged = fade(card.charged, charges > 0 ? 1 : 0);
    card.twice = fade(card.twice, charges > 1 ? 1 : 0);
    card.missed = fade(card.missed, missed ? 1 : 0);
    lane.cards.set(offset, card);
  }
  // Whatever left the snapshot is beyond the ends of the tape.
  const first = messages[0]?.offset ?? 0;
  const last = messages.at(-1)?.offset ?? -1;
  for (const offset of lane.cards.keys()) {
    if (offset < first || offset > last) lane.cards.delete(offset);
  }
}

/** Everything one frame needs. */
export interface GroupFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: GroupSnapshot;
  current: GroupSnapshot;
  alpha: number;
  visuals: GroupVisuals;
  palette: RenderPalette;
  /** Payments travelling along the links and breathing consumers; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the consumer group scene. */
export function drawGroupScene(frame: GroupFrame): void {
  const { ctx, width, height, palette } = frame;
  const fit = fitScene(width, height, GROUP_SCENE_WIDTH, GROUP_SCENE_HEIGHT);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  // Mint is for payments that are done, so no consumer wears it.
  const colors = seriesColors(palette).filter((color) => color !== palette.served);
  drawLinks(frame, colors);
  drawTapes(frame, colors);
  if (frame.animate) drawFetched(frame);
  drawConsumers(frame, colors);
  drawWords(frame);
  drawLegend(frame);
  ctx.restore();
}

const ownerColor = (
  { owner }: GroupPartitionView,
  colors: readonly string[],
  palette: RenderPalette,
) => (owner === null ? palette.mist : (colors[owner] as string));

const linkOf = ({ from }: LaneVisual, partition: number): Curve =>
  linkCurve(
    { x: from.x + CONSUMERS.radius + 2, y: from.y },
    { x: LANES.linkX, y: laneY(partition) },
  );

function drawLinks({ ctx, current, visuals, palette }: GroupFrame, colors: readonly string[]) {
  ctx.lineWidth = 1.4;
  for (const partition of current.partitions) {
    const lane = visuals.lanes[partition.id] as LaneVisual;
    const curve = linkOf(lane, partition.id);
    ctx.strokeStyle = ownerColor(partition, colors, palette);
    ctx.globalAlpha = 0.55 * lane.linked * (1 - lane.paused);
    strokeCurve(ctx, curve);
    // Loose while the partition is being handed over.
    ctx.globalAlpha = 0.5 * lane.paused;
    ctx.setLineDash([2, 4]);
    strokeCurve(ctx, curve);
    ctx.setLineDash([]);
  }
  ctx.globalAlpha = 1;
}

function drawTapes(frame: GroupFrame, colors: readonly string[]): void {
  const { ctx, current, visuals, palette } = frame;
  for (const partition of current.partitions) {
    const lane = visuals.lanes[partition.id] as LaneVisual;
    const y = laneY(partition.id);
    const awake = lerp(1, 0.5, lane.paused);

    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(LANES.left, y);
    ctx.lineTo(LANES.right, y);
    ctx.stroke();

    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.textAlign = 'center';
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.mist;
    ctx.fillText(`P${partition.id}`, LANES.labelX, y + 3.3);

    drawGap(frame, lane, y);
    for (const card of lane.cards.values()) drawCard(ctx, card, lane.head, y, awake, palette);
    drawPin(ctx, lane, y, palette);
    drawHead(frame, partition, y, ownerColor(partition, colors, palette), awake);

    const more = partition.length - partition.position - VIEW_AHEAD;
    if (more > 0) {
      ctx.globalAlpha = 1;
      ctx.font = readableFont(ctx, SMALL_FONT);
      ctx.textAlign = 'right';
      ctx.fillStyle = palette.warm;
      ctx.fillText(`+${more}`, LANES.right, y + 3.3);
    }
  }
  ctx.globalAlpha = 1;
}

/** Left edge of the card at an offset: where the tape is cut into "read" and "not yet". */
const cutX = (offset: number, head: number) =>
  Math.min(Math.max(tapeX(offset - 0.5, head), LANES.left), LANES.right);

/** The stretch a crash would repeat or skip, tinted red unless the list makes it harmless. */
function drawGap({ ctx, current, palette }: GroupFrame, lane: LaneVisual, y: number): void {
  const pin = cutX(lane.saved, lane.head);
  const head = cutX(lane.head, lane.head);
  const width = Math.abs(pin - head);
  if (width < 0.5) return;
  const harmless = current.checkFirst && pin < head;
  ctx.fillStyle = harmless ? palette.served : palette.dropped;
  ctx.globalAlpha = 0.17;
  ctx.beginPath();
  ctx.roundRect(Math.min(pin, head), y - PIN.height, width, PIN.height * 2, 5);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** One payment: hollow while it waits, mint once charged, red with a 2 or a cross if it went wrong. */
function drawCard(
  ctx: CanvasRenderingContext2D,
  card: CardVisual,
  head: number,
  y: number,
  strength: number,
  palette: RenderPalette,
): void {
  // A new payment slides in from the right.
  const x = tapeX(card.payment.offset, head) + (1 - card.life) * EDGE;
  const edge = clamp01((x - LANES.left) / EDGE) * clamp01((LANES.right - x) / EDGE);
  paintCard(ctx, card, x, y, card.life * edge * strength, palette);
}

/** Paints a card in the state its numbers say, wherever it is. The legend uses it too. */
function paintCard(
  ctx: CanvasRenderingContext2D,
  { charged, twice, missed }: Pick<CardVisual, 'charged' | 'twice' | 'missed'>,
  x: number,
  y: number,
  strength: number,
  palette: RenderPalette,
): void {
  if (strength < 0.02) return;
  ctx.beginPath();
  ctx.roundRect(x - CARD.width / 2, y - CARD.height / 2, CARD.width, CARD.height, CARD.radius);
  ctx.globalAlpha = strength;
  ctx.fillStyle = palette.raised;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.globalAlpha = strength * (1 - charged) * (1 - missed) * 0.8;
  ctx.strokeStyle = palette.mist;
  ctx.stroke();
  ctx.fillStyle = palette.served;
  ctx.globalAlpha = strength * charged * (1 - twice) * 0.62;
  ctx.fill();
  if (twice > 0.02) {
    ctx.globalAlpha = strength * twice;
    ctx.fillStyle = palette.dropped;
    ctx.fill();
    ctx.fillStyle = palette.base;
    ctx.font = readableFont(ctx, CARD_FONT);
    ctx.textAlign = 'center';
    ctx.fillText('2', x, y + 3);
  }
  if (missed > 0.02) {
    ctx.globalAlpha = strength * missed;
    ctx.strokeStyle = palette.dropped;
    ctx.setLineDash([2.5, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x - 2, y - 2);
    ctx.lineTo(x + 2, y + 2);
    ctx.moveTo(x + 2, y - 2);
    ctx.lineTo(x - 2, y + 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** The bookmark, stuck into the tape from above. */
function drawPin(
  ctx: CanvasRenderingContext2D,
  { saved, head }: Pick<LaneVisual, 'saved' | 'head'>,
  y: number,
  palette: RenderPalette,
): void {
  paintPin(ctx, cutX(saved, head), y, palette);
}

function paintPin(ctx: CanvasRenderingContext2D, x: number, y: number, palette: RenderPalette) {
  ctx.globalAlpha = 1;
  ctx.strokeStyle = palette.ink;
  ctx.fillStyle = palette.ink;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(x, y - PIN.height);
  ctx.lineTo(x, y + PIN.height - 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - PIN.width, y - PIN.height - 3);
  ctx.lineTo(x + PIN.width, y - PIN.height - 3);
  ctx.lineTo(x, y - PIN.height + 4);
  ctx.closePath();
  ctx.fill();
}

/** The read head: a frame in the consumer's color that fills while a payment is handled. */
function drawHead(
  { ctx, previous, current, alpha, palette }: GroupFrame,
  { id, owner }: GroupPartitionView,
  y: number,
  color: string,
  awake: number,
): void {
  const frame = () => {
    ctx.beginPath();
    const { width, height, radius } = HEAD;
    ctx.roundRect(HEAD_X - width / 2, y - height / 2, width, height, radius);
  };
  frame();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = owner === null ? palette.mist : color;
  ctx.globalAlpha = 0.45 * awake;
  ctx.stroke();

  const consumer = current.consumers.find(({ work }) => work?.partition === id);
  // One the group has given up on still has its hands on an old payment, not on this one.
  if (!consumer?.work || consumer.id !== owner || !consumer.member) return;
  const progress = workProgress(previous, consumer, alpha);
  ctx.save();
  ctx.beginPath();
  // Rises like a level, so progress reads at any size.
  const top = y + HEAD.height / 2 + 1 - (HEAD.height + 2) * progress;
  ctx.rect(HEAD_X - HEAD.width, top, HEAD.width * 2, HEAD.height * 2);
  ctx.clip();
  frame();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

/** How far a consumer is with its payment, blended between two ticks. */
function workProgress(
  previous: GroupSnapshot,
  { id, work }: GroupConsumerView,
  alpha: number,
): number {
  if (!work) return 0;
  const last = previous.consumers[id]?.work;
  const same = last?.partition === work.partition && last.offset === work.offset;
  return lerp(same ? last.progress : 0, work.progress, alpha);
}

/** The payment being handled travels along the link to its consumer. */
function drawFetched({ ctx, previous, current, alpha, visuals, palette }: GroupFrame): void {
  for (const consumer of current.consumers) {
    const { work, partitions } = consumer;
    if (!work || !partitions.includes(work.partition)) continue;
    const t = workProgress(previous, consumer, alpha) / FETCHED_AT;
    if (t >= 1) continue;
    const [a, b, c, d] = linkOf(visuals.lanes[work.partition] as LaneVisual, work.partition);
    drawTravelling(ctx, [d, c, b, a], t, palette.served, 0.8);
  }
}

const STATE_LABELS: Partial<Record<GroupConsumerView['state'], string>> = {
  off: 'free place',
  leaving: 'leaving',
  frozen: 'frozen',
  down: 'crashed',
};

function drawConsumers(
  { ctx, current, visuals, palette, animate }: GroupFrame,
  colors: readonly string[],
): void {
  for (const { id, state, member, silence } of current.consumers) {
    const { life, present, cracked, silent } = visuals.consumers[id] as ConsumerVisual;
    const at = consumerAt(id);
    const { radius } = CONSUMERS;
    const ring = (size: number, to = 1) => {
      ctx.beginPath();
      ctx.arc(at.x, at.y, size, -Math.PI / 2, (to * 2 - 0.5) * Math.PI);
      ctx.stroke();
    };
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1 - present;
    ctx.setLineDash([3, 4]);
    ring(radius);
    ctx.setLineDash([]);
    if (present > 0.02) {
      ctx.save();
      // Grows into its place instead of appearing in it.
      ctx.translate(at.x, at.y);
      ctx.scale(lerp(0.6, 1, present), lerp(0.6, 1, present));
      drawNode(ctx, {
        at: { x: 0, y: 0 },
        color: colors[id] as string,
        palette,
        life: life * present,
        radius,
        clockMs: visuals.clockMs,
        phase: id * 0.45,
        animate: animate && state === 'up',
      });
      drawCrack(ctx, { x: 0, y: 0 }, cracked * present, palette.dropped);
      ctx.restore();
    }
    if (silent > 0.02) {
      ctx.strokeStyle = palette.warm;
      ctx.lineWidth = 2;
      ctx.globalAlpha = silent;
      ring(radius + 4, member ? silence : 1);
    }
    ctx.globalAlpha = 1;
    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.textAlign = 'center';
    ctx.fillStyle = state === 'up' ? palette.ink : palette.mist;
    const label =
      member || state === 'off' || state === 'down' ? STATE_LABELS[state] : 'thrown out';
    ctx.fillText(label ?? `consumer ${id + 1}`, at.x, at.y + CONSUMERS.labelY);
  }
  ctx.globalAlpha = 1;
}

/** Title, what the group is going through, and what the line of heads is. */
function drawWords({ ctx, current, visuals, palette }: GroupFrame): void {
  ctx.textAlign = 'left';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.ink;
  ctx.fillText('payments', LEFT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  const rule = current.saveWhen === 'after' ? 'charge, then save' : 'save, then charge';
  ctx.fillText(rule, LEFT, 33);
  ctx.textAlign = 'center';
  ctx.fillText('reading now', HEAD_X, HEAD_LABEL_Y);

  const [headline, detail] = visuals.statusText;
  ctx.globalAlpha = visuals.status;
  ctx.textAlign = 'right';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.warm;
  ctx.fillText(headline, RIGHT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText(detail, RIGHT, 33);
  ctx.globalAlpha = 1;
}

/** What each kind of card means. Widths are fixed so the row is evenly spread. */
const LEGEND = [
  { x: 24, text: 'waiting', charged: 0, twice: 0, missed: 0 },
  { x: 94, text: 'charged', charged: 1, twice: 0, missed: 0 },
  { x: 166, text: 'twice', charged: 1, twice: 1, missed: 0 },
  { x: 226, text: 'missed', charged: 0, twice: 0, missed: 1 },
] as const;
const LEGEND_PIN_X = 293;

function drawLegend({ ctx, palette }: GroupFrame): void {
  const word = (text: string, x: number) => {
    ctx.globalAlpha = 1;
    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.mist;
    ctx.fillText(text, x + CARD.width, LEGEND_Y + 3.3);
  };
  for (const { x, text, ...card } of LEGEND) {
    paintCard(ctx, card, x, LEGEND_Y, 1, palette);
    word(text, x);
  }
  paintPin(ctx, LEGEND_PIN_X, LEGEND_Y + 2, palette);
  word('saved bookmark', LEGEND_PIN_X);
}
