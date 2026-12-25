/**
 * Drawing for the distributed transactions lesson. Laid out in a fixed
 * 400 x 310 design space and scaled to fit, like the other scenes.
 *
 * The services write on a roll of paper that moves to the left, like notes on
 * a score. Each service has a line of its own, and a bar is as long as the
 * service was taken. Two-phase commit looks like a chord: three bars that end
 * together. A saga looks like a staircase, and undoing one walks back down. A
 * place that is held is striped, so a crash of the desk shows as three striped
 * bars that just don't end.
 *
 * On the right is the present: the services at the edge of the paper, the
 * lines in front of them, and the desk that tells them what to do.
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
import { drawLink } from '../link';
import { drawCrack, drawLoadGlow, drawNode } from '../node';
import { blendProgress, drawBurst, drawTravelling, packetsById } from '../packet';
import { seriesColors, type RenderPalette } from '../palette';
import {
  isReply,
  SERVICES,
  type MessageKind,
  type Service,
  type TripSnapshot,
  type WaitingView,
  type WorkView,
} from '../../sim/models/tripBooking';
import { drawLegendRow } from '../legend';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const TRIP_SCENE_WIDTH = 400;
export const TRIP_SCENE_HEIGHT = 310;

const LEFT = 14;
const RIGHT = 386;
/** The paper: where the present is, and how fast it moves away from there. */
const PAPER = { left: 14, now: 262, unitsPerMs: 0.028 };
const LANE = { first: 92, pitch: 74, height: 24 };
const SERVICE = { x: 282, radius: 16 };
const DESK = { x: 362, y: LANE.first + LANE.pitch, radius: 20 };
/** The line of people below a service. The first one stands closest to it. */
const LINE = { x: 290, drop: 27, pitch: 9.5, size: 3.6 };
const BAR_RADIUS = 6;
/** The old end of the paper fades out over this distance. */
const FADE_WIDTH = 46;
const STRIPE_PITCH = 7;
const LEGEND_Y = 298;

const RESULT_EASE_MS = 200;
const FADE_EASE_MS = 170;
const LINE_EASE_MS = 150;
/** The crash is the moment the lesson is about, so it takes its time. */
const CRASH_EASE_MS = 380;
/** How long someone who got in takes to disappear into the service. */
const GO_IN_MS = 260;

const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const NUMBER_FONT = '700 10px "Bricolage Grotesque Variable", system-ui, sans-serif';
const NAME_FONT = '600 11.5px "Bricolage Grotesque Variable", system-ui, sans-serif';
const TITLE_FONT = '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif';

/** How much a bar looks like each of its possible ends, each 0 to 1. */
interface BarVisual {
  /** Striped, as long as a place is only held. */
  held: number;
  /** Booked for real, or work that is done. */
  solid: number;
  /** Let go or undone: only an outline stays. */
  hollow: number;
  refused: number;
}

interface PersonVisual extends Point {
  trip: number | null;
  shown: number;
  service: Service;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface TripVisuals {
  bars: Map<number, BarVisual>;
  people: Map<number, PersonVisual>;
  /** 1 while the desk is up, 0 while it is down. */
  life: number;
  status: number;
  /** Said last, so it can fade out after it stopped being true. */
  statusText: readonly [string, string];
  clockMs: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createTripVisuals(): TripVisuals {
  return {
    bars: new Map(),
    people: new Map(),
    life: 1,
    status: 0,
    statusText: ['', ''],
    clockMs: 0,
    first: true,
  };
}

const laneY = (service: Service) => LANE.first + service * LANE.pitch;

const serviceSpot = (service: Service): Point => ({ x: SERVICE.x, y: laneY(service) });

/** Where a moment is on the paper. Old ones slide out of the picture on the left. */
export function paperX(atMs: number, nowMs: number): number {
  return PAPER.now - (nowMs - atMs) * PAPER.unitsPerMs;
}

/** Place number `at` in the line of a service. */
export function lineSpot(service: Service, at: number): Point {
  return { x: LINE.x - at * LINE.pitch, y: laneY(service) + LINE.drop };
}

const count = (amount: number, one: string, many: string) =>
  `${amount} ${amount === 1 ? one : many}`;

/** Headline and detail while something is wrong with the desk, or null. */
export function tripStatus({
  desk,
  holding,
  half,
}: Pick<TripSnapshot, 'desk' | 'holding' | 'half'>): readonly [string, string] | null {
  if (desk === 'up') return null;
  if (desk === 'crashing') return ['about to crash', 'at the worst moment'];
  if (holding > 0) return ['the desk is gone', `${count(holding, 'service', 'services')} stuck`];
  return half > 0
    ? ['the desk is gone', `${count(half, 'trip', 'trips')} half booked`]
    : ['the desk is gone', 'nothing left open'];
}

/** A lane per trip color would run out, so colors repeat; the number on the bar doesn't. */
function tripColor(palette: RenderPalette, trip: number | null): string {
  if (trip === null) return palette.mist;
  const [sky, , violet, , plum] = seriesColors(palette);
  return [sky, violet, plum][trip % 3] ?? palette.request;
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateTripVisuals(
  visuals: TripVisuals,
  snapshot: TripSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  visuals.clockMs += frameMs;
  visuals.life = easeToward(visuals.life, snapshot.desk === 'down' ? 0 : 1, ms, CRASH_EASE_MS);
  updateBars(visuals, snapshot.work, ms);
  updatePeople(visuals, snapshot.lines, ms);
  const status = tripStatus(snapshot);
  if (status) visuals.statusText = status;
  visuals.status = easeToward(visuals.status, status ? 1 : 0, ms, FADE_EASE_MS);
  visuals.first = false;
}

function updateBars(visuals: TripVisuals, work: readonly WorkView[], ms: number): void {
  const present = new Set<number>();
  for (const { id, heldMs, result } of work) {
    present.add(id);
    let bar = visuals.bars.get(id);
    if (!bar) {
      bar = { held: 0, solid: 0, hollow: 0, refused: 0 };
      visuals.bars.set(id, bar);
    }
    const ease = (from: number, yes: boolean) => easeToward(from, yes ? 1 : 0, ms, RESULT_EASE_MS);
    bar.held = ease(bar.held, result === 'open' && heldMs !== null);
    bar.solid = ease(bar.solid, result === 'booked' || result === 'done');
    bar.hollow = ease(bar.hollow, result === 'off' || result === 'undone');
    bar.refused = ease(bar.refused, result === 'no');
  }
  for (const id of visuals.bars.keys()) if (!present.has(id)) visuals.bars.delete(id);
}

function updatePeople(
  visuals: TripVisuals,
  lines: readonly (readonly WaitingView[])[],
  ms: number,
): void {
  const present = new Set<number>();
  lines.forEach((line, index) => {
    const service = index as Service;
    line.forEach(({ id, trip }, at) => {
      present.add(id);
      const spot = lineSpot(service, at);
      let person = visuals.people.get(id);
      if (!person) {
        person = { ...spot, x: spot.x - LINE.pitch, trip, service, shown: 0 };
        visuals.people.set(id, person);
      }
      person.x = easeToward(person.x, spot.x, ms, LINE_EASE_MS);
      person.y = easeToward(person.y, spot.y, ms, LINE_EASE_MS);
      person.shown = easeToward(person.shown, 1, ms, FADE_EASE_MS);
    });
  });
  for (const [id, person] of visuals.people) {
    if (present.has(id)) continue;
    // Up into the service they were waiting for.
    const { x, y } = serviceSpot(person.service);
    person.x = easeToward(person.x, x, ms, LINE_EASE_MS);
    person.y = easeToward(person.y, y, ms, LINE_EASE_MS);
    person.shown -= ms / GO_IN_MS;
    if (person.shown <= 0) visuals.people.delete(id);
  }
}

/** Everything one frame needs. */
export interface TripFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: TripSnapshot;
  current: TripSnapshot;
  alpha: number;
  visuals: TripVisuals;
  palette: RenderPalette;
  /** Travelling messages and breathing nodes; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the travel desk. */
export function drawTripScene(frame: TripFrame): void {
  const { ctx, width, height, previous, current, alpha } = frame;
  const fit = fitScene(width, height, TRIP_SCENE_WIDTH, TRIP_SCENE_HEIGHT);
  const nowMs = lerp(previous.timeMs, current.timeMs, alpha);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawLanes(frame);
  drawThreads(frame, nowMs);
  for (const work of current.work) drawBar(frame, work, nowMs);
  fadePaper(frame, fit.offsetX / fit.scale);
  drawLinks(frame);
  drawPeople(frame);
  if (frame.animate) drawMessages(frame);
  for (const service of [0, 1, 2] as const) drawService(frame, service);
  drawDesk(frame);
  drawWords(frame);
  drawLegend(frame);
  ctx.restore();
}

/** Wipes the old end of the paper softly, so everything on it slides out instead of ending. */
function fadePaper({ ctx }: TripFrame, offsetX: number): void {
  const wipe = ctx.createLinearGradient(PAPER.left, 0, PAPER.left + FADE_WIDTH, 0);
  wipe.addColorStop(0, 'rgb(0 0 0 / 1)');
  wipe.addColorStop(1, 'rgb(0 0 0 / 0)');
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = wipe;
  // From the edge of the canvas on, which can be further out than the scene.
  const from = -offsetX - 1;
  ctx.fillRect(from, 0, PAPER.left + FADE_WIDTH - from, TRIP_SCENE_HEIGHT);
  ctx.restore();
}

function drawLanes({ ctx, palette }: TripFrame): void {
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  for (const service of [0, 1, 2] as const) {
    ctx.beginPath();
    ctx.moveTo(PAPER.left, laneY(service));
    ctx.lineTo(PAPER.now, laneY(service));
    ctx.stroke();
  }
}

/**
 * Joins the bars of a trip. A chord gets a straight line through the end all
 * three share, a saga a curve from each step to the next one.
 */
function drawThreads({ ctx, current, palette }: TripFrame, nowMs: number): void {
  const trips = new Map<number, WorkView[]>();
  for (const one of current.work) {
    if (one.trip !== null) trips.set(one.trip, [...(trips.get(one.trip) ?? []), one]);
  }
  ctx.lineWidth = 1.6;
  for (const [trip, bars] of trips) {
    ctx.strokeStyle = tripColor(palette, trip);
    bars.slice(1).forEach((bar, at) => {
      const before = bars[at] as WorkView;
      const steps = before.endMs !== null && before.endMs < bar.startMs;
      if (steps) {
        const from = { x: paperX(before.endMs as number, nowMs), y: laneY(before.service) };
        const to = { x: paperX(bar.startMs, nowMs), y: laneY(bar.service) };
        ctx.globalAlpha = 0.6;
        strokeCurve(ctx, linkCurve(from, to));
      } else if (before.endMs !== null && before.endMs === bar.endMs) {
        const x = paperX(bar.endMs, nowMs) - 1;
        ctx.globalAlpha = 0.6;
        ctx.beginPath();
        ctx.moveTo(x, laneY(before.service));
        ctx.lineTo(x, laneY(bar.service));
        ctx.stroke();
      }
    });
  }
  ctx.globalAlpha = 1;
}

/** One bar: as long as the service was taken, filled by how that ended. */
function drawBar({ ctx, visuals, palette }: TripFrame, work: WorkView, nowMs: number): void {
  const look = visuals.bars.get(work.id);
  const left = paperX(work.startMs, nowMs);
  const right = paperX(work.endMs ?? nowMs, nowMs);
  const width = right - left;
  if (!look || width < 0.5 || right < PAPER.left) return;
  const { service, trip, kind } = work;
  const walkIn = kind === 'walk-in';
  const height = walkIn ? LANE.height * 0.42 : LANE.height;
  const top = laneY(service) - height / 2;
  const color = tripColor(palette, trip);
  const radius = Math.min(BAR_RADIUS, width / 2, height / 2);

  const trace = () => {
    ctx.beginPath();
    ctx.roundRect(left, top, width, height, radius);
  };
  // The lane must not shine through, or hollow bars look crossed out.
  trace();
  ctx.globalAlpha = 1;
  ctx.fillStyle = palette.base;
  ctx.fill();
  ctx.fillStyle = color;
  const undo = kind === 'undo';
  const solid = undo ? 0 : look.solid;
  ctx.globalAlpha = lerp(lerp(0.26, walkIn ? 0.5 : 0.92, solid), 0.06, look.hollow);
  ctx.fill();

  if (look.held > 0.02) {
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = look.held * 0.55;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    // Stripes are fixed to the paper, so a growing bar uncovers more of them.
    ctx.beginPath();
    const end = PAPER.now - (nowMs - (work.heldMs ?? nowMs)) * PAPER.unitsPerMs;
    for (let x = end; x < right + height; x += STRIPE_PITCH) {
      if (x < left - height) continue;
      ctx.moveTo(x, top + height);
      ctx.lineTo(x + height * 0.6, top);
    }
    ctx.stroke();
    ctx.restore();
  }

  if (!walkIn) {
    ctx.globalAlpha = lerp(0.85, 0.55, look.hollow);
    ctx.strokeStyle = look.refused > 0.5 ? palette.dropped : color;
    ctx.lineWidth = 1.2;
    if (look.hollow > 0.5 || undo) ctx.setLineDash([2.5, 3]);
    trace();
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (look.refused > 0.02) {
    ctx.globalAlpha = look.refused;
    ctx.fillStyle = palette.dropped;
    trace();
    ctx.fill();
  }
  if (trip !== null && width > 11) {
    // In the middle of what can be seen, so a long bar keeps its number in view.
    const middle = (Math.max(left, Math.min(PAPER.left, right - width / 2)) + right) / 2;
    ctx.globalAlpha = clamp01((width - 11) / 4);
    ctx.fillStyle = look.solid > 0.5 && !undo ? palette.base : palette.ink;
    if (look.refused > 0.5) ctx.fillStyle = palette.base;
    if (undo) drawUndoArrow(ctx, middle, laneY(service));
    else {
      ctx.font = readableFont(ctx, NUMBER_FONT);
      ctx.textAlign = 'center';
      ctx.fillText(String(trip), middle, laneY(service) + 3.6);
    }
  }
  ctx.globalAlpha = 1;
}

/** A small arrow that turns back. It marks work that takes back earlier work. */
function drawUndoArrow(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x - 4, y - 2);
  ctx.lineTo(x + 1.5, y - 2);
  ctx.arc(x + 1.5, y + 0.6, 2.6, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x - 2, y + 3.2);
  ctx.moveTo(x - 1.6, y - 4.4);
  ctx.lineTo(x - 4, y - 2);
  ctx.lineTo(x - 1.6, y + 0.4);
  ctx.stroke();
}

const cableOf = (service: Service): Curve =>
  linkCurve(
    { x: DESK.x - DESK.radius, y: DESK.y },
    {
      x: SERVICE.x + SERVICE.radius,
      y: laneY(service),
    },
  );

function drawLinks({ ctx, visuals, palette }: TripFrame): void {
  for (const service of [0, 1, 2] as const) {
    drawLink(ctx, cableOf(service), palette.line, visuals.life);
  }
}

function drawPeople({ ctx, visuals, palette }: TripFrame): void {
  for (const { x, y, trip, shown } of visuals.people.values()) {
    ctx.globalAlpha = clamp01(shown);
    ctx.fillStyle = tripColor(palette, trip);
    ctx.beginPath();
    // Trips are squares, like their bars; walk-ins are people.
    if (trip === null) ctx.arc(x, y, LINE.size, 0, Math.PI * 2);
    else ctx.roundRect(x - LINE.size, y - LINE.size, LINE.size * 2, LINE.size * 2, 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawMessages({ ctx, previous, current, alpha, palette }: TripFrame): void {
  const staged = <T extends { id: number; progress: number }>(one: T) => ({ ...one, stage: 'way' });
  const before = packetsById(previous.messages.map(staged));
  const colorOf = (kind: MessageKind, trip: number) => {
    if (kind === 'yes' || kind === 'commit') return palette.served;
    if (kind === 'no' || kind === 'cancel') return palette.dropped;
    return tripColor(palette, trip);
  };
  for (const message of current.messages) {
    const { id, kind, trip, service } = message;
    const t = blendProgress(before.get(id), staged(message), alpha);
    const cable = cableOf(service);
    const path = isReply(kind) ? ([...cable].reverse() as unknown as Curve) : cable;
    drawTravelling(ctx, path, t, colorOf(kind, trip), 0.95);
  }
}

/** Small pictures for the services, drawn around the origin in about 14 x 14 units. */
const ICONS: readonly ((ctx: CanvasRenderingContext2D) => void)[] = [
  (ctx) => {
    // A plane from above, nose up to the right.
    ctx.rotate(Math.PI / 4);
    ctx.moveTo(0, -7.5);
    ctx.quadraticCurveTo(1.6, -6, 1.5, -2.6);
    ctx.lineTo(7, 1.4);
    ctx.lineTo(7, 3);
    ctx.lineTo(1.4, 1.4);
    ctx.lineTo(1.1, 4.8);
    ctx.lineTo(2.9, 6.4);
    ctx.lineTo(2.9, 7.4);
    ctx.lineTo(0, 6.6);
    ctx.lineTo(-2.9, 7.4);
    ctx.lineTo(-2.9, 6.4);
    ctx.lineTo(-1.1, 4.8);
    ctx.lineTo(-1.4, 1.4);
    ctx.lineTo(-7, 3);
    ctx.lineTo(-7, 1.4);
    ctx.lineTo(-1.5, -2.6);
    ctx.quadraticCurveTo(-1.6, -6, 0, -7.5);
  },
  (ctx) => {
    // A bed from the side.
    ctx.roundRect(-7.5, -5, 1.8, 10, 0.8);
    ctx.roundRect(-5, -2.6, 4, 3, 1.2);
    ctx.roundRect(-7, 0.9, 14.5, 2.4, 0.8);
    ctx.roundRect(-0.4, -1.6, 7.9, 3, 1.2);
    ctx.roundRect(5.8, 2, 1.7, 3, 0.7);
  },
  (ctx) => {
    // A car from the side, with gaps for the wheels.
    ctx.moveTo(-7.5, 2.6);
    ctx.lineTo(-7.5, -0.2);
    ctx.quadraticCurveTo(-7.3, -1.4, -5, -1.6);
    ctx.lineTo(-3, -4.6);
    ctx.lineTo(2.4, -4.6);
    ctx.lineTo(4.8, -1.6);
    ctx.quadraticCurveTo(7.4, -1.4, 7.5, 0.2);
    ctx.lineTo(7.5, 2.6);
    ctx.closePath();
    ctx.moveTo(-2, 3.2);
    ctx.arc(-4, 3.2, 2, 0, Math.PI * 2);
    ctx.moveTo(6, 3.2);
    ctx.arc(4, 3.2, 2, 0, Math.PI * 2);
  },
];

/** A service at the edge of the paper. It glows in the color of what it works on. */
function drawService(
  { ctx, current, visuals, palette, animate }: TripFrame,
  service: Service,
): void {
  const at = serviceSpot(service);
  const busy = current.work.find((one) => one.service === service && one.endMs === null);
  const color = busy ? tripColor(palette, busy.trip) : palette.mist;
  const stuck = current.desk === 'down' && busy?.heldMs != null;
  if (busy && animate) {
    const glow = stuck ? palette.warm : color;
    drawLoadGlow(ctx, at, glow, 0.35, visuals.clockMs, stuck ? 1.1 : 0.5, SERVICE.radius);
  }
  drawNode(ctx, {
    at,
    color: stuck ? palette.warm : color,
    palette,
    radius: SERVICE.radius,
    clockMs: visuals.clockMs,
    phase: service * 0.4,
    animate,
    core: false,
  });
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.fillStyle = palette.ink;
  ctx.beginPath();
  ICONS[service]?.(ctx);
  ctx.fill();
  ctx.restore();
  ctx.font = readableFont(ctx, NAME_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.ink;
  ctx.fillText(SERVICES[service], at.x, at.y - 23);
}

/** The desk, with a crack when it is down and a ring for every trip that ends. */
function drawDesk({ ctx, current, visuals, palette, animate }: TripFrame): void {
  const { life, clockMs } = visuals;
  if (animate && current.desk === 'crashing') {
    drawLoadGlow(ctx, DESK, palette.dropped, 0.45, clockMs, 1.6, DESK.radius);
  }
  drawNode(ctx, {
    at: DESK,
    color: life > 0.5 ? palette.ink : palette.dropped,
    palette,
    life,
    radius: DESK.radius,
    clockMs,
    animate,
    core: false,
  });
  ctx.font = readableFont(ctx, NAME_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = lerp(0.45, 1, life);
  ctx.fillText('Desk', DESK.x, DESK.y + 4);
  ctx.globalAlpha = 1;
  drawCrack(ctx, DESK, 1 - life, palette.dropped);
  for (const { booked, progress } of current.farewells) {
    drawBurst(ctx, DESK, DESK.radius, progress, booked ? palette.served : palette.dropped);
  }
}

/** Title, what the picture is, and what is going on. */
function drawWords({ ctx, current, visuals, palette }: TripFrame): void {
  ctx.textAlign = 'left';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.ink;
  ctx.fillText(current.plan === 'commit' ? 'two-phase commit' : 'saga', LEFT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText(
    current.plan === 'commit' ? 'ask all three, then decide' : 'one step after the other',
    LEFT,
    33,
  );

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

/** Width and height of a legend swatch: a short piece of a booking bar. */
const SWATCH = { width: 16, height: 9, radius: 3 };

/** What the bars mean. */
function drawLegend({ ctx, palette }: TripFrame): void {
  const color = palette.request;
  const swatch = (text: string, paint: (x: number, y: number) => void) => ({
    text,
    markWidth: SWATCH.width,
    paintMark: (x: number, y: number) => {
      ctx.beginPath();
      ctx.roundRect(
        x - SWATCH.width / 2,
        y - SWATCH.height / 2,
        SWATCH.width,
        SWATCH.height,
        SWATCH.radius,
      );
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      paint(x, y);
    },
  });
  drawLegendRow(
    ctx,
    [
      swatch('booked', () => ctx.fill()),
      swatch('held', (x, y) => {
        ctx.globalAlpha = 0.26;
        ctx.fill();
        ctx.clip();
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let stripe = x - 12; stripe < x + 12; stripe += 6) {
          ctx.moveTo(stripe, y + 5);
          ctx.lineTo(stripe + 6, y - 5);
        }
        ctx.stroke();
      }),
      swatch('let go or undone', () => {
        ctx.globalAlpha = 0.8;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([2.5, 3]);
        ctx.stroke();
      }),
      swatch('no car', () => {
        ctx.fillStyle = palette.dropped;
        ctx.fill();
      }),
      {
        text: 'walk-in',
        markWidth: LINE.size * 2,
        paintMark: (x, y) => {
          ctx.fillStyle = palette.mist;
          ctx.beginPath();
          ctx.arc(x, y, LINE.size, 0, Math.PI * 2);
          ctx.fill();
        },
      },
    ],
    { left: LEFT, right: RIGHT, y: LEGEND_Y, font: SMALL_FONT, color: palette.mist },
  );
}
