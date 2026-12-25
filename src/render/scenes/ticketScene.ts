/**
 * Drawing for the CAP lesson. Laid out in a fixed 400 x 310 design space and
 * scaled to fit, like the other scenes.
 *
 * One round theatre, seen from above. Each half of the picture is the whole
 * seat plan of one ticket office, mirrored in the middle, so two plans that
 * agree look symmetric and every difference stands out. The line between the
 * offices runs through the aisle. When it is cut, the picture tears along the
 * middle and the halves drift apart. When it is back, the halves close again
 * and every sale flies straight across to its mirror image.
 *
 * West sells round seats and East square ones, so color never tells them
 * apart alone.
 */
import {
  bezierPoint,
  clamp01,
  easeToward,
  fitScene,
  lerp,
  linkCurve,
  travelEase,
  type Point,
} from '../geometry';
import { drawLoadGlow, drawNode } from '../node';
import { blendProgress, drawTravellingOn, packetsById } from '../packet';
import type { RenderPalette } from '../palette';
import {
  SEAT_COUNT,
  SEAT_RINGS,
  shareOf,
  type CustomerView,
  type Office,
  type TicketSnapshot,
} from '../../sim/models/ticketOffices';
import { drawLegendRow } from '../legend';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const TICKET_SCENE_WIDTH = 400;
export const TICKET_SCENE_HEIGHT = 310;

/** What the two offices are called, by index. */
export const OFFICE_NAMES = ['West', 'East'] as const;

const LEFT = 14;
const RIGHT = 386;
const CENTER = { x: 200, y: 165 };
/** Distance of the first ring from the stage, and between rings. */
const RING = { first: 30, pitch: 17 };
const PLATE_RADIUS = 109;
const STAGE_RADIUS = 13;
const SEAT_RADIUS = 5.6;
/** How far each half keeps from the middle, whole and torn. */
const HALF_GAP = { whole: 3, torn: 16 };
/** Outline of the tear: offsets along the edge. Both halves share it, so they fit together. */
const TEAR = [0, 3, -2, 2, -4, 1, -2, 4, -1, 3, -3, 2, -3, 1, 0];
const OFFICE = { x: 42, radius: 17, ringRadius: 22 };
/** The queue below an office: columns that start at the outside. */
const QUEUE = { top: 40, pitch: 12, rows: 6, column: 13 };
/** Where customers come from. */
const DOOR_Y = 300;
const CUSTOMER_SIZE = 4;
/** How far refused customers get before they are out of sight. */
const WALK_OFF = { x: 20, y: 26 };
/** Part of the way on which messages and copies fade at the cut. */
const LOST = { from: 0.34, to: 0.48 };
/** A seat fills when its customer gets there, not when the ticket is sold. */
const SEATED_AT = 0.8;
const LEGEND_Y = 296;

const FADE_EASE_MS = 170;
/** Outer rings empty a little later, so the next show sweeps outward from the stage. */
const RING_EASE_MS = 110;
/** The tear opens and closes slowly: it's the moment the lesson is about. */
const TEAR_EASE_MS = 420;
const QUEUE_EASE_MS = 160;
const PATIENCE_EASE_MS = 80;
/** How long someone takes to leave the seat that was sold twice. */
const APOLOGY_MS = 1500;

const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const NAME_FONT = '700 13px "Bricolage Grotesque Variable", system-ui, sans-serif';
const TITLE_FONT = '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif';

/** One seat on one plan. Levels run from 0 to 1. */
interface SeatVisual {
  /** How much it is filled by each seller. */
  by: [number, number];
  twice: number;
  /** Sold on the other plan only, by each seller. This office can't know. */
  ghost: [number, number];
  /** Not this office's to sell. */
  dimmed: number;
}

interface CustomerVisual {
  x: number;
  y: number;
  stage: CustomerView['stage'];
  /** Where it was when its stage began. */
  from: Point;
}

/** Someone whose seat turned out to belong to somebody else. */
interface Apology {
  office: Office;
  seat: number;
  ageMs: number;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface TicketVisuals {
  /** By office, then by seat. */
  seats: [SeatVisual[], SeatVisual[]];
  customers: Map<number, CustomerVisual>;
  apologies: Apology[];
  /** Sellers on the last snapshot, to notice who loses a seat. */
  lastSold: readonly (readonly (Office | null)[])[] | null;
  /** 0 for a whole picture, 1 for a torn one. */
  torn: number;
  patience: [number, number];
  patienceShown: [number, number];
  status: number;
  /** Said last, so it can fade out after it stopped being true. */
  statusText: readonly [string, string];
  clockMs: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

const RING_OF_SEAT = SEAT_RINGS.flatMap((seats, ring) =>
  Array.from({ length: seats }, (_, at) => ({ ring, at, seats })),
);

/** Fresh visuals; the first update puts everything where it belongs. */
export function createTicketVisuals(): TicketVisuals {
  const plan = () =>
    Array.from({ length: SEAT_COUNT }, (): SeatVisual => ({
      by: [0, 0],
      twice: 0,
      ghost: [0, 0],
      dimmed: 0,
    }));
  return {
    seats: [plan(), plan()],
    customers: new Map(),
    apologies: [],
    lastSold: null,
    torn: 0,
    patience: [1, 1],
    patienceShown: [0, 0],
    status: 0,
    statusText: ['', ''],
    clockMs: 0,
    first: true,
  };
}

const sideOf = (office: Office) => (office === 0 ? -1 : 1);

/** Where a seat is on an office's half. The two halves mirror each other at any `torn`. */
export function seatSpot(office: Office, seat: number, torn: number): Point {
  const { ring, at, seats } = RING_OF_SEAT[seat] as (typeof RING_OF_SEAT)[number];
  const radius = RING.first + ring * RING.pitch;
  const angle = ((at + 0.5) / seats - 0.5) * Math.PI;
  const gap = lerp(HALF_GAP.whole, HALF_GAP.torn, torn);
  return {
    x: CENTER.x + sideOf(office) * (gap + radius * Math.cos(angle)),
    y: CENTER.y + radius * Math.sin(angle),
  };
}

const officeSpot = (office: Office): Point => ({
  x: office === 0 ? OFFICE.x : TICKET_SCENE_WIDTH - OFFICE.x,
  y: CENTER.y,
});

/** Place number `at` in an office's queue. */
export function queueSpot(office: Office, at: number): Point {
  const column = Math.floor(at / QUEUE.rows);
  const { x, y } = officeSpot(office);
  // The second column goes outward, the third one inward.
  const shift = column === 0 ? 0 : column % 2 === 1 ? 1 : -1;
  return {
    x: x + sideOf(office) * shift * QUEUE.column,
    y: y + QUEUE.top + (at % QUEUE.rows) * QUEUE.pitch,
  };
}

/** Headline and detail about the line, or null while it works. */
export function ticketStatus({
  phase,
  rule,
  differing,
}: Pick<TicketSnapshot, 'phase' | 'rule' | 'differing'>): readonly [string, string] | null {
  if (phase === 'whole') return null;
  const seats = `${differing} ${differing === 1 ? 'seat differs' : 'seats differ'}`;
  if (phase === 'merging') {
    return differing > 0
      ? ['comparing the plans', seats]
      : ['the plans agree again', 'first come, first served'];
  }
  if (rule === 'sell') return ['the plans drift apart', seats];
  if (rule === 'share') return ['each sells its half', 'the other half stays closed'];
  return ['the line is cut', 'nobody gets a ticket'];
}

/** What an office is doing, in two or three words. */
function officeNote({ phase, rule }: TicketSnapshot): string {
  if (phase === 'whole') return 'asks first';
  if (phase === 'merging') return 'compares';
  return rule === 'sell' ? 'sells alone' : rule === 'share' ? 'sells its half' : 'says no';
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateTicketVisuals(
  visuals: TicketVisuals,
  snapshot: TicketSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  const fade = (from: number, to: number) => easeToward(from, to, ms, FADE_EASE_MS);
  const { phase, rule, offices, customers } = snapshot;
  visuals.clockMs += frameMs;
  visuals.torn = easeToward(visuals.torn, phase === 'cut' ? 1 : 0, ms, TEAR_EASE_MS);

  noticeApologies(visuals, snapshot, frameMs);
  const walking = new Set(
    customers
      .filter(({ stage, progress }) => stage === 'seat' && progress < SEATED_AT)
      .map(({ office, seat }) => `${office}:${seat}`),
  );
  for (const office of [0, 1] as const) {
    const mine = offices[office].sold;
    const theirs = offices[office === 0 ? 1 : 0].sold;
    const closed = phase === 'cut' && rule === 'share';
    visuals.seats[office].forEach((seat, at) => {
      const seller = walking.has(`${office}:${at}`) ? null : (mine[at] ?? null);
      const sweepMs = FADE_EASE_MS + (RING_OF_SEAT[at]?.ring ?? 0) * RING_EASE_MS;
      const away = phase !== 'whole' && mine[at] === null ? (theirs[at] ?? null) : null;
      for (const who of [0, 1] as const) {
        const to = seller === who ? 1 : 0;
        seat.by[who] = easeToward(seat.by[who], to, ms, to === 1 ? FADE_EASE_MS : sweepMs);
        seat.ghost[who] = fade(seat.ghost[who], away === who ? 1 : 0);
      }
      const twice = mine[at] !== null && theirs[at] !== null && mine[at] !== theirs[at];
      seat.twice = fade(seat.twice, twice && seller !== null ? 1 : 0);
      seat.dimmed = fade(seat.dimmed, closed && shareOf(at) !== office ? 1 : 0);
    });
    const { patience } = offices[office];
    visuals.patienceShown[office] = fade(visuals.patienceShown[office], patience === null ? 0 : 1);
    if (patience !== null) {
      const from = visuals.patience[office];
      // A fresh wait starts full at once; winding back up would look like time gained.
      visuals.patience[office] =
        patience > from ? patience : easeToward(from, patience, ms, PATIENCE_EASE_MS);
    }
  }
  updateCustomers(visuals, customers, ms);

  const status = ticketStatus(snapshot);
  if (status) visuals.statusText = status;
  visuals.status = fade(visuals.status, status ? 1 : 0);
  visuals.first = false;
}

/** A seat that goes straight from one seller to the other was sold twice. */
function noticeApologies(
  visuals: TicketVisuals,
  { offices, phase }: TicketSnapshot,
  frameMs: number,
): void {
  for (const apology of visuals.apologies) apology.ageMs += frameMs;
  visuals.apologies = visuals.apologies.filter(({ ageMs }) => ageMs < APOLOGY_MS);
  for (const office of [0, 1] as const) {
    offices[office].sold.forEach((seller, seat) => {
      const last = visuals.lastSold?.[office]?.[seat] ?? null;
      if (phase === 'whole' || seller === null || last === null || last === seller) return;
      visuals.apologies.push({ office, seat, ageMs: 0 });
    });
  }
  visuals.lastSold = offices.map(({ sold }) => sold);
}

function updateCustomers(
  visuals: TicketVisuals,
  customers: readonly CustomerView[],
  ms: number,
): void {
  const queued = [0, 0];
  const present = new Set<number>();
  for (const { id, office, stage } of customers) {
    present.add(id);
    const door = { x: officeSpot(office).x, y: DOOR_Y };
    let visual = visuals.customers.get(id);
    if (!visual) {
      visual = { ...door, stage, from: door };
      visuals.customers.set(id, visual);
    }
    if (visual.stage !== stage) {
      visual.from = { x: visual.x, y: visual.y };
      visual.stage = stage;
    }
    if (stage !== 'arrive' && stage !== 'wait') continue;
    const spot = queueSpot(office, queued[office] as number);
    queued[office] = (queued[office] as number) + 1;
    visual.x = easeToward(visual.x, spot.x, ms, QUEUE_EASE_MS);
    visual.y = easeToward(visual.y, spot.y, ms, QUEUE_EASE_MS);
  }
  for (const id of visuals.customers.keys()) if (!present.has(id)) visuals.customers.delete(id);
}

/** Everything one frame needs. */
export interface TicketFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: TicketSnapshot;
  current: TicketSnapshot;
  alpha: number;
  visuals: TicketVisuals;
  palette: RenderPalette;
  /** Travelling dots and breathing offices; off for reduced motion. */
  animate: boolean;
}

const colorOf = (palette: RenderPalette, office: Office) =>
  office === 0 ? palette.request : palette.balancer;

/** Paints one frame of the theatre. */
export function drawTicketScene(frame: TicketFrame): void {
  const { ctx, width, height } = frame;
  const fit = fitScene(width, height, TICKET_SCENE_WIDTH, TICKET_SCENE_HEIGHT);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  ctx.lineCap = 'round';
  for (const office of [0, 1] as const) drawPlate(frame, office);
  drawWire(frame);
  for (const office of [0, 1] as const) drawSeats(frame, office);
  if (frame.animate) drawTravellers(frame);
  drawApologies(frame);
  for (const office of [0, 1] as const) drawOffice(frame, office);
  drawCustomers(frame);
  drawWords(frame);
  drawLegend(frame);
  ctx.restore();
}

/** An office's mark: a disc for West, a rounded square for East. */
function tracePerson(ctx: CanvasRenderingContext2D, office: Office, at: Point, size: number): void {
  ctx.beginPath();
  if (office === 0) ctx.arc(at.x, at.y, size, 0, Math.PI * 2);
  else {
    const half = size * 0.9;
    ctx.roundRect(at.x - half, at.y - half, half * 2, half * 2, half * 0.45);
  }
}

/** Half of the theatre. Its straight edge turns into a torn one when the line is cut. */
function drawPlate({ ctx, visuals, palette }: TicketFrame, office: Office): void {
  const { torn } = visuals;
  const side = sideOf(office);
  const edge = CENTER.x + side * (lerp(HALF_GAP.whole, HALF_GAP.torn, torn) - 2);
  const light = ctx.createRadialGradient(
    edge,
    CENTER.y,
    STAGE_RADIUS,
    edge,
    CENTER.y,
    PLATE_RADIUS,
  );
  light.addColorStop(0, palette.raised);
  light.addColorStop(1, `color-mix(in srgb, ${palette.raised} 45%, ${palette.base})`);
  ctx.beginPath();
  ctx.arc(edge, CENTER.y, PLATE_RADIUS, -Math.PI / 2, Math.PI / 2, office === 0);
  TEAR.forEach((offset, at) => {
    const y = CENTER.y + PLATE_RADIUS * (1 - (2 * at) / (TEAR.length - 1));
    ctx.lineTo(edge + offset * torn, y);
  });
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = light;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  ctx.stroke();

  // The stage is torn as well: it belongs to both plans.
  ctx.beginPath();
  ctx.arc(edge + side * 1.5, CENTER.y, STAGE_RADIUS, -Math.PI / 2, Math.PI / 2, office === 0);
  ctx.closePath();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = palette.warm;
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** The line between the offices, with two loose ends while it is cut. */
function drawWire({ ctx, visuals, palette }: TicketFrame): void {
  const { torn } = visuals;
  for (const office of [0, 1] as const) {
    const side = sideOf(office);
    const start = officeSpot(office).x - side * OFFICE.radius;
    const end = CENTER.x + side * HALF_GAP.torn * torn;
    ctx.strokeStyle = palette.mist;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(start, CENTER.y);
    ctx.lineTo(end, CENTER.y);
    ctx.stroke();
    if (torn < 0.02) continue;
    ctx.globalAlpha = torn;
    ctx.fillStyle = palette.dropped;
    ctx.beginPath();
    ctx.arc(end, CENTER.y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawSeats({ ctx, visuals, palette }: TicketFrame, office: Office): void {
  visuals.seats[office].forEach((seat, at) => {
    const spot = seatSpot(office, at, visuals.torn);
    const shown = lerp(1, 0.28, seat.dimmed);
    const filled = Math.max(...seat.by);
    ctx.lineWidth = 1;
    if (filled < 0.98) {
      ctx.globalAlpha = (1 - filled) * (1 - Math.max(...seat.ghost)) * shown * 0.75;
      ctx.strokeStyle = palette.mist;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, 3.6, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const who of [0, 1] as const) {
      const color = colorOf(palette, who);
      if (seat.by[who] > 0.02) {
        // Grows into place, so a sale reads as somebody sitting down.
        ctx.globalAlpha = seat.by[who] * lerp(1, 0.5, seat.dimmed);
        ctx.fillStyle = color;
        tracePerson(ctx, who, spot, SEAT_RADIUS * lerp(0.5, 1, seat.by[who]));
        ctx.fill();
      }
      if (seat.ghost[who] > 0.02) {
        ctx.globalAlpha = seat.ghost[who] * 0.9;
        ctx.strokeStyle = color;
        ctx.setLineDash([2, 2.4]);
        tracePerson(ctx, who, spot, SEAT_RADIUS + 0.4);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    if (seat.twice > 0.02) {
      ctx.globalAlpha = seat.twice;
      ctx.strokeStyle = palette.dropped;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, SEAT_RADIUS + lerp(6, 2, seat.twice), 0, Math.PI * 2);
      ctx.stroke();
    }
  });
  ctx.globalAlpha = 1;
}

/** Questions and answers in the aisle, and sales that fly over to the other plan. */
function drawTravellers({ ctx, previous, current, alpha, visuals, palette }: TicketFrame): void {
  // Something that runs into the cut gets no further than the tear.
  const paint = (path: (t: number) => Point, t: number, color: string, lost: boolean, size = 1) => {
    if (lost && t > LOST.to) return;
    ctx.save();
    const last = lost ? lerp(1, 0.2, clamp01((t - LOST.from) / (LOST.to - LOST.from))) : 1;
    drawTravellingOn(ctx, path, t, color, size * last);
    ctx.restore();
  };
  const staged = <T extends { id: number; progress: number }>(one: T) => ({ ...one, stage: 'way' });

  const messagesBefore = packetsById(previous.messages.map(staged));
  for (const message of current.messages) {
    const { id, kind, from, lost } = message;
    const t = blendProgress(messagesBefore.get(id), staged(message), alpha);
    const to: Office = from === 0 ? 1 : 0;
    const start = officeSpot(from).x - sideOf(from) * OFFICE.radius;
    const end = officeSpot(to).x - sideOf(to) * OFFICE.radius;
    const path = (along: number) => ({ x: lerp(start, end, along), y: CENTER.y });
    paint(path, t, kind === 'yes' ? palette.served : colorOf(palette, from), lost, 0.85);
  }

  const copiesBefore = packetsById(previous.copies.map(staged));
  for (const copy of current.copies) {
    const { id, seat, from, seller, lost } = copy;
    const t = blendProgress(copiesBefore.get(id), staged(copy), alpha);
    const start = seatSpot(from, seat, visuals.torn);
    const end = seatSpot(from === 0 ? 1 : 0, seat, visuals.torn);
    const path = (along: number) => ({ x: lerp(start.x, end.x, along), y: start.y });
    paint(path, t, colorOf(palette, seller), lost);
  }
}

/** Somebody has to get up again: a red ring widens and they sink away. */
function drawApologies({ ctx, visuals, palette, animate }: TicketFrame): void {
  for (const { office, seat, ageMs } of visuals.apologies) {
    const t = ageMs / APOLOGY_MS;
    const spot = seatSpot(office, seat, visuals.torn);
    ctx.globalAlpha = (1 - t) ** 1.5;
    ctx.strokeStyle = palette.dropped;
    ctx.fillStyle = palette.dropped;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, SEAT_RADIUS + 2 + (animate ? t * 7 : 0), 0, Math.PI * 2);
    ctx.stroke();
    if (!animate) continue;
    const loser: Office = visuals.lastSold?.[office]?.[seat] === 0 ? 1 : 0;
    tracePerson(ctx, loser, { x: spot.x, y: spot.y + t * t * 34 }, CUSTOMER_SIZE);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawOffice(frame: TicketFrame, office: Office): void {
  const { ctx, current, visuals, palette, animate } = frame;
  const at = officeSpot(office);
  const color = colorOf(palette, office);
  const busy = clamp01(current.offices[office].waiting / 4);
  if (animate) drawLoadGlow(ctx, at, color, busy * 0.35, visuals.clockMs, 0.5, OFFICE.radius);
  drawNode(ctx, {
    at,
    color,
    palette,
    radius: OFFICE.radius,
    clockMs: visuals.clockMs,
    phase: office * 0.5,
    animate,
    core: false,
  });
  ctx.textAlign = 'center';
  ctx.font = readableFont(ctx, NAME_FONT);
  ctx.fillStyle = palette.ink;
  ctx.fillText((OFFICE_NAMES[office] as string).charAt(0), at.x, at.y + 4.6);

  const shown = visuals.patienceShown[office];
  if (shown > 0.02) {
    ctx.globalAlpha = shown;
    ctx.strokeStyle = palette.warm;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const end = (visuals.patience[office] * 2 - 0.5) * Math.PI;
    ctx.arc(at.x, at.y, OFFICE.ringRadius, -Math.PI / 2, end);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.fillText(OFFICE_NAMES[office] as string, at.x, at.y - 42);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText(officeNote(current), at.x, at.y - 29);
}

function drawCustomers({
  ctx,
  previous,
  current,
  alpha,
  visuals,
  palette,
  animate,
}: TicketFrame): void {
  const before = packetsById(previous.customers);
  for (const customer of current.customers) {
    const { id, office, seat, stage } = customer;
    const visual = visuals.customers.get(id);
    if (!visual) continue;
    const t = blendProgress(before.get(id), customer, alpha);
    const color = colorOf(palette, office);
    const { from } = visual;
    if (stage === 'seat') {
      if (!animate) continue;
      const path = linkCurve(from, seatSpot(office, seat, visuals.torn));
      ctx.globalAlpha = 1 - clamp01((t - SEATED_AT) / (1 - SEATED_AT));
      ctx.fillStyle = color;
      tracePerson(ctx, office, bezierPoint(path, travelEase(t / SEATED_AT)), CUSTOMER_SIZE);
      ctx.fill();
      continue;
    }
    if (stage === 'leave') {
      const along = animate ? t : 0;
      ctx.globalAlpha = (1 - t) ** 1.3;
      ctx.fillStyle = palette.dropped;
      const spot = {
        x: from.x + sideOf(office) * WALK_OFF.x * along,
        y: from.y + WALK_OFF.y * along * along,
      };
      tracePerson(ctx, office, spot, CUSTOMER_SIZE);
      ctx.fill();
      continue;
    }
    ctx.globalAlpha = stage === 'arrive' ? clamp01(t * 2.5) : 1;
    ctx.fillStyle = color;
    tracePerson(ctx, office, visual, CUSTOMER_SIZE);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Title, what the picture is, and what is going on. */
function drawWords({ ctx, visuals, palette }: TicketFrame): void {
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.ink;
  ctx.fillText('one theatre, two seat plans', LEFT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText('mirrored as long as they agree', LEFT, 33);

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

/** What the marks mean. */
function drawLegend({ ctx, palette }: TicketFrame): void {
  const person = (office: Office) => ({
    text: `${OFFICE_NAMES[office]} sold it`,
    markWidth: 10,
    paintMark: (x: number, y: number) => {
      ctx.fillStyle = colorOf(palette, office);
      tracePerson(ctx, office, { x, y }, 4.6);
      ctx.fill();
    },
  });
  const ring = (text: string, paint: () => void) => ({
    text,
    markWidth: 10,
    paintMark: (x: number, y: number) => {
      paint();
      ctx.beginPath();
      ctx.arc(x, y, 4.8, 0, Math.PI * 2);
      ctx.stroke();
    },
  });
  drawLegendRow(
    ctx,
    [
      person(0),
      person(1),
      ring('sold over there', () => {
        ctx.strokeStyle = palette.mist;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2.4]);
      }),
      ring('sold twice', () => {
        ctx.strokeStyle = palette.dropped;
        ctx.lineWidth = 1.8;
      }),
    ],
    { left: LEFT, right: RIGHT, y: LEGEND_Y, font: SMALL_FONT, color: palette.mist },
  );
}
