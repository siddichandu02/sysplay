/**
 * Drawing for the CDN and DNS lesson. Laid out in a fixed 400 x 310 design
 * space and scaled to fit, like the other scenes.
 *
 * A small map at night. Land is a field of faint dots, cities are clusters of
 * warm lights, and every trip is an arc between two places. Everything travels
 * at the same speed, so a long arc is a slow trip: the far city's edge is close
 * by, but its edge's way to the origin crosses half the map.
 *
 * Around every edge sits a ring of its copies, one notch per file. A notch
 * shrinks as its copy gets older and turns amber when the origin has something
 * newer. A thin line ties each city to the edge DNS named for it, with a small
 * ring around the city for how long that answer is still good.
 */
import {
  bezierPoint,
  clamp01,
  easeToward,
  fitScene,
  lerp,
  type Curve,
  type Point,
} from '../geometry';
import { drawCrack, drawLoadGlow, drawNode } from '../node';
import { blendProgress, drawBurst, drawFall, drawTravelling, packetsById } from '../packet';
import type { RenderPalette } from '../palette';
import {
  CITY_NAMES,
  NEW_FILE,
  PLACES,
  pointOf,
  travelMs,
  type CityIndex,
  type EdgeMessageView,
  type EdgeSnapshot,
  type MapPoint,
  type PlaceRef,
} from '../../sim/models/edgeNetwork';
import { drawLegendRow } from '../legend';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const EDGE_SCENE_WIDTH = 400;
export const EDGE_SCENE_HEIGHT = 310;

const LEFT = 14;
const RIGHT = 386;
/** Where the 1000 x 500 map lands in the design space. */
const MAP = { x: 20, y: 56, scale: 0.36, yScale: 0.44 };
const ORIGIN_RADIUS = 15;
const EDGE_RADIUS = 10;
/** The ring of copies around an edge. */
const RING = { radius: 15.5, width: 3.2, gap: 0.09 };
const DNS_RADIUS = 9;
/** The ring around a city that shows how long its DNS answer is still good. */
const ANSWER_RING = 12;
/** How far an arc bows up, as a share of its length, by the kind of trip. */
const BOW = { local: 0.18, long: 0.24, dns: 0.12 };
/** The dots that stand for land: spacing, and the soft blobs they fill. */
const DOT_PITCH = 9;
const LAND: readonly { x: number; y: number; rx: number; ry: number }[] = [
  { x: 170, y: 340, rx: 210, ry: 150 },
  { x: 600, y: 380, rx: 115, ry: 105 },
  { x: 880, y: 310, rx: 125, ry: 140 },
  { x: 520, y: 60, rx: 90, ry: 45 },
];
const LIGHTS_PER_CITY = 15;
const LEGEND_Y = 298;

const SWING_EASE_MS = 420;
const FADE_EASE_MS = 200;
/** Breaking an edge is the moment the lesson is about, so it takes its time. */
const BREAK_EASE_MS = 380;
const HEAT_EASE_MS = 300;

const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const NAME_FONT = '600 11px "Bricolage Grotesque Variable", system-ui, sans-serif';
const TITLE_FONT = '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif';

/** A map point in design space. */
export function toScene({ x, y }: MapPoint): Point {
  return { x: MAP.x + x * MAP.scale, y: MAP.y + y * MAP.yScale };
}

/**
 * The arc between two places, bowed upward like a flight path on a map.
 * The control points sit at a third and two thirds, so the arc is symmetric
 * and a reply can use the same one backwards.
 */
export function arcBetween(from: Point, to: Point, bow: number): Curve {
  const lift = Math.hypot(to.x - from.x, to.y - from.y) * bow;
  const at = (share: number) => ({
    x: lerp(from.x, to.x, share),
    y: lerp(from.y, to.y, share) - lift,
  });
  return [from, at(1 / 3), at(2 / 3), to];
}

/** How much an arc between two kinds of place bows. */
function bowOf(from: PlaceRef, to: PlaceRef): number {
  if (from.kind === 'dns' || to.kind === 'dns') return BOW.dns;
  if (from.kind === 'origin' || to.kind === 'origin') return BOW.long;
  return BOW.local;
}

/** The arc a message travels along, from its sender to its receiver. */
export function messagePath({ from, to }: Pick<EdgeMessageView, 'from' | 'to'>): Curve {
  return arcBetween(toScene(pointOf(from)), toScene(pointOf(to)), bowOf(from, to));
}

/** One way travel time as a short label, rounded to tens of ms. */
export function msLabel(ms: number): string {
  return `${Math.round(ms / 10) * 10} ms`;
}

/** Headline and detail when something is going on, or null. */
export function edgeStatus({
  edges,
  failover,
  launching,
  launch,
}: Pick<EdgeSnapshot, 'edges' | 'failover' | 'launching' | 'launch'>):
  readonly [string, string] | null {
  const failing = edges.findIndex(({ state }) => state === 'failing');
  if (failing !== -1) return ['about to break', 'right after its city asked DNS'];
  if (failover && edges[failover.edge]?.state === 'down') {
    const name = CITY_NAMES[failover.edge].toLowerCase();
    return [`${name} edge is down`, `${failover.failed} visitors lost there`];
  }
  if (launching && launch) {
    const times = launch.originRequests === 1 ? 'time' : 'times';
    return ['new file out', `origin asked ${launch.originRequests} ${times}`];
  }
  return null;
}

/** A point that eases toward its target. */
interface Glide extends Point {
  shown: number;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface EdgeVisuals {
  /** Where each city's DNS line ends, gliding to a new edge. */
  answers: Glide[];
  /** 1 while an edge works, 0 while it is broken. */
  edgeLife: number[];
  originHeat: number;
  status: number;
  /** Said last, so it can fade out after it stopped being true. */
  statusText: readonly [string, string];
  clockMs: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createEdgeVisuals(): EdgeVisuals {
  return {
    answers: PLACES.cities.map((city) => ({ ...toScene(city), shown: 0 })),
    edgeLife: [1, 1, 1],
    originHeat: 0,
    status: 0,
    statusText: ['', ''],
    clockMs: 0,
    first: true,
  };
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateEdgeVisuals(
  visuals: EdgeVisuals,
  snapshot: EdgeSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  visuals.clockMs += frameMs;
  snapshot.cities.forEach(({ edge }, city) => {
    const glide = visuals.answers[city] as Glide;
    const target = edge === null ? toScene(PLACES.cities[city as CityIndex]) : edgeSpot(edge);
    glide.x = easeToward(glide.x, target.x, ms, SWING_EASE_MS);
    glide.y = easeToward(glide.y, target.y, ms, SWING_EASE_MS);
    glide.shown = easeToward(glide.shown, edge === null ? 0 : 1, ms, FADE_EASE_MS);
  });
  snapshot.edges.forEach(({ state }, edge) => {
    const life = visuals.edgeLife[edge] ?? 1;
    visuals.edgeLife[edge] = easeToward(life, state === 'down' ? 0 : 1, ms, BREAK_EASE_MS);
  });
  const heat = clamp01((snapshot.originBusy + snapshot.originLine) / 6);
  visuals.originHeat = easeToward(visuals.originHeat, heat, ms, HEAT_EASE_MS);
  const status = edgeStatus(snapshot);
  if (status) visuals.statusText = status;
  visuals.status = easeToward(visuals.status, status ? 1 : 0, ms, FADE_EASE_MS);
  visuals.first = false;
}

const edgeSpot = (edge: CityIndex) => toScene(PLACES.edges[edge]);
const citySpot = (city: CityIndex) => toScene(PLACES.cities[city]);
const ORIGIN_SPOT = toScene(PLACES.origin);
const DNS_SPOT = toScene(PLACES.dns);
const CITY_INDICES: readonly CityIndex[] = [0, 1, 2];

/** Everything one frame needs. */
export interface EdgeFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: EdgeSnapshot;
  current: EdgeSnapshot;
  alpha: number;
  visuals: EdgeVisuals;
  palette: RenderPalette;
  /** Travelling messages, twinkling lights and breathing nodes; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the map. */
export function drawEdgeScene(frame: EdgeFrame): void {
  const { ctx, width, height } = frame;
  const fit = fitScene(width, height, EDGE_SCENE_WIDTH, EDGE_SCENE_HEIGHT);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawLand(frame);
  drawRoutes(frame);
  for (const city of CITY_INDICES) drawCity(frame, city);
  drawAnswers(frame);
  if (frame.animate) drawMessages(frame);
  drawFarewells(frame);
  drawDns(frame);
  drawOrigin(frame);
  for (const edge of CITY_INDICES) drawEdge(frame, edge);
  drawWords(frame);
  drawLegend(frame);
  ctx.restore();
}

/** Is a map point on land? Land is a few soft blobs, so the coast is round. */
function onLand(x: number, y: number): boolean {
  return LAND.some((blob) => ((x - blob.x) / blob.rx) ** 2 + ((y - blob.y) / blob.ry) ** 2 < 1);
}

/** The dots are the same every frame; work them out once. */
const LAND_DOTS: readonly Point[] = (() => {
  const dots: Point[] = [];
  for (let y = MAP.y + 4; y < MAP.y + 500 * MAP.yScale; y += DOT_PITCH) {
    for (let x = MAP.x + 2; x < MAP.x + 1000 * MAP.scale; x += DOT_PITCH) {
      const map = { x: (x - MAP.x) / MAP.scale, y: (y - MAP.y) / MAP.yScale };
      if (onLand(map.x, map.y)) dots.push({ x, y });
    }
  }
  return dots;
})();

function drawLand({ ctx, palette }: EdgeFrame): void {
  ctx.fillStyle = palette.mist;
  ctx.globalAlpha = 0.3;
  ctx.beginPath();
  for (const { x, y } of LAND_DOTS) {
    ctx.moveTo(x + 0.8, y);
    ctx.arc(x, y, 0.8, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** The long ways from the edges to the origin, labelled with how long they take. */
function drawRoutes({ ctx, palette, visuals }: EdgeFrame): void {
  for (const edge of CITY_INDICES) {
    const curve = arcBetween(edgeSpot(edge), ORIGIN_SPOT, BOW.long);
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = lerp(0.3, 0.9, visuals.edgeLife[edge] ?? 1);
    ctx.setLineDash([1, 4]);
    ctx.beginPath();
    const [p0, p1, p2, p3] = curve;
    ctx.moveTo(p0.x, p0.y);
    ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // Nearer the edge than the middle, so the label stays clear of the near edge.
    const top = bezierPoint(curve, 0.4);
    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.mist;
    ctx.fillText(msLabel(travelMs(PLACES.edges[edge], PLACES.origin)), top.x, top.y - 5);
  }
  ctx.globalAlpha = 1;
}

/** Small positions of a city's lights around its center, the same every frame. */
const LIGHTS: readonly (readonly { x: number; y: number; size: number; phase: number }[])[] =
  CITY_INDICES.map((city) =>
    Array.from({ length: LIGHTS_PER_CITY }, (_, at) => {
      // A golden-angle spiral packs lights densely in the middle, like a town.
      const angle = at * 2.39996 + city;
      const reach = 2.2 * Math.sqrt(at + 0.5);
      return {
        x: Math.cos(angle) * reach * 1.4,
        y: Math.sin(angle) * reach * 0.8,
        size: at < 4 ? 1.3 : 0.9,
        phase: (at * 0.77 + city) % 1,
      };
    }),
  );

function drawCity({ ctx, current, visuals, palette, animate }: EdgeFrame, city: CityIndex): void {
  const at = citySpot(city);
  ctx.fillStyle = palette.warm;
  for (const light of LIGHTS[city] ?? []) {
    const twinkle = animate ? 0.5 + 0.5 * Math.sin(visuals.clockMs / 900 + light.phase * 6.28) : 1;
    ctx.globalAlpha = 0.45 + 0.4 * twinkle;
    ctx.beginPath();
    ctx.arc(at.x + light.x, at.y + light.y, light.size, 0, Math.PI * 2);
    ctx.fill();
  }
  // How long the DNS answer is still good, as a ring that runs down.
  const view = current.cities[city];
  if (view && view.edge !== null) {
    ctx.globalAlpha = view.lookingUp ? 0.35 : 0.7;
    ctx.strokeStyle = palette.mist;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(at.x, at.y, ANSWER_RING, -Math.PI / 2, -Math.PI / 2 + view.life * Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.font = readableFont(ctx, NAME_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.ink;
  ctx.fillText(CITY_NAMES[city], at.x, at.y + 25);
  if (view && view.waiting > 0) {
    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.fillStyle = palette.mist;
    ctx.fillText(`${view.waiting} waiting for DNS`, at.x, at.y + 37);
  }
}

/** The line from each city to the edge DNS named for it, with how long the trip takes. */
function drawAnswers({ ctx, current, visuals, palette }: EdgeFrame): void {
  CITY_INDICES.forEach((city) => {
    const glide = visuals.answers[city] as Glide;
    if (glide.shown < 0.02) return;
    const from = citySpot(city);
    const curve = arcBetween(from, glide, BOW.local);
    const edge = current.cities[city]?.edge;
    const broken = edge != null && current.edges[edge]?.state === 'down';
    ctx.strokeStyle = broken ? palette.dropped : palette.request;
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = glide.shown * 0.75;
    const [p0, p1, p2, p3] = curve;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    ctx.stroke();
    if (edge != null && edge !== city) {
      // Sent somewhere else: say how much longer the way is.
      const middle = bezierPoint(curve, 0.5);
      ctx.globalAlpha = glide.shown;
      ctx.font = readableFont(ctx, SMALL_FONT);
      ctx.textAlign = 'center';
      ctx.fillStyle = palette.mist;
      const ms = travelMs(PLACES.cities[city], PLACES.edges[edge]);
      ctx.fillText(msLabel(ms), middle.x, middle.y - 5);
    }
  });
  ctx.globalAlpha = 1;
}

function messageColor(palette: RenderPalette, message: EdgeMessageView): string {
  switch (message.kind) {
    case 'request':
      return palette.request;
    case 'response':
      if (message.stale) return palette.warm;
      return message.hit ? palette.served : palette.balancer;
    case 'fetch':
    case 'copy':
      return message.stale ? palette.warm : palette.balancer;
    case 'purge':
      return palette.dropped;
    case 'lookup':
    case 'answer':
      return palette.mist;
  }
}

function drawMessages({ ctx, previous, current, alpha, palette }: EdgeFrame): void {
  const staged = (one: EdgeMessageView) => ({ ...one, stage: 'way' });
  const before = packetsById(previous.messages.map(staged));
  for (const message of current.messages) {
    const t = blendProgress(before.get(message.id), staged(message), alpha);
    const small = message.kind === 'lookup' || message.kind === 'answer';
    drawTravelling(ctx, messagePath(message), t, messageColor(palette, message), small ? 0.6 : 0.8);
  }
}

/** A ring where a visitor got the file, or a drop where one was lost. */
function drawFarewells({ ctx, current, palette }: EdgeFrame): void {
  for (const { id, city, edge, outcome, stale, progress } of current.farewells) {
    if (outcome === 'failed') {
      drawFall(ctx, edgeSpot(edge), EDGE_RADIUS, id, progress, palette.dropped);
      continue;
    }
    const color = stale ? palette.warm : outcome === 'hit' ? palette.served : palette.balancer;
    drawBurst(ctx, citySpot(city), 4, progress, color);
  }
}

function drawDns({ ctx, palette, visuals, animate }: EdgeFrame): void {
  drawNode(ctx, {
    at: DNS_SPOT,
    color: palette.mist,
    palette,
    radius: DNS_RADIUS,
    clockMs: visuals.clockMs,
    phase: 1.3,
    animate,
  });
  ctx.font = readableFont(ctx, NAME_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.fillText('DNS', DNS_SPOT.x + DNS_RADIUS + 5, DNS_SPOT.y + 4);
}

function drawOrigin({ ctx, current, visuals, palette, animate }: EdgeFrame): void {
  if (animate && visuals.originHeat > 0.02) {
    const glow = visuals.originHeat > 0.6 ? palette.warm : palette.balancer;
    drawLoadGlow(
      ctx,
      ORIGIN_SPOT,
      glow,
      0.5 * visuals.originHeat,
      visuals.clockMs,
      1,
      ORIGIN_RADIUS,
    );
  }
  drawNode(ctx, {
    at: ORIGIN_SPOT,
    color: palette.balancer,
    palette,
    radius: ORIGIN_RADIUS,
    clockMs: visuals.clockMs,
    animate,
    core: false,
  });
  ctx.font = readableFont(ctx, NAME_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.ink;
  ctx.fillText(`v${current.version}`, ORIGIN_SPOT.x, ORIGIN_SPOT.y + 4);
  ctx.fillText('Origin', ORIGIN_SPOT.x, ORIGIN_SPOT.y + ORIGIN_RADIUS + 14);
  if (current.originLine > 0) {
    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.fillStyle = palette.mist;
    ctx.fillText(
      `${current.originLine} in line`,
      ORIGIN_SPOT.x,
      ORIGIN_SPOT.y + ORIGIN_RADIUS + 26,
    );
  }
}

/** An edge with its ring of copies: a notch per file, shorter as the copy gets older. */
function drawEdge({ ctx, current, visuals, palette, animate }: EdgeFrame, edge: CityIndex): void {
  const at = edgeSpot(edge);
  const life = visuals.edgeLife[edge] ?? 1;
  const view = current.edges[edge];
  const failing = view?.state === 'failing';
  if (animate && failing) {
    drawLoadGlow(ctx, at, palette.dropped, 0.45, visuals.clockMs, 1.6, EDGE_RADIUS);
  }
  const copies = view?.copies ?? [];
  const slice = (Math.PI * 2) / copies.length;
  ctx.lineWidth = RING.width;
  ctx.lineCap = 'butt';
  copies.forEach((copy, file) => {
    const start = -Math.PI / 2 + file * slice + RING.gap;
    const full = slice - RING.gap * 2;
    // An empty notch is a faint groove, so the ring reads as places to fill.
    ctx.strokeStyle = palette.line;
    ctx.globalAlpha = 0.5 * lerp(0.4, 1, life);
    ctx.beginPath();
    ctx.arc(at.x, at.y, RING.radius, start, start + full);
    ctx.stroke();
    if (!copy) return;
    const color = copy.stale ? palette.warm : file === NEW_FILE ? palette.balancer : palette.served;
    ctx.strokeStyle = color;
    ctx.globalAlpha = life * lerp(0.55, 1, copy.life);
    ctx.beginPath();
    ctx.arc(at.x, at.y, RING.radius, start, start + full * Math.max(0.12, copy.life));
    ctx.stroke();
  });
  ctx.lineCap = 'round';
  ctx.globalAlpha = 1;
  drawNode(ctx, {
    at,
    color: life > 0.5 ? palette.request : palette.dropped,
    palette,
    life,
    radius: EDGE_RADIUS,
    clockMs: visuals.clockMs,
    phase: edge * 0.5,
    animate,
  });
  drawCrack(ctx, at, 1 - life, palette.dropped, 1.1);
}

/** Title, what the picture is, and what is going on. */
function drawWords({ ctx, current, visuals, palette }: EdgeFrame): void {
  const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;
  ctx.textAlign = 'left';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.ink;
  ctx.fillText('one origin, three edges', LEFT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText(
    `copies live ${seconds(current.edgeTtlMs)}, DNS answers ${seconds(current.dnsTtlMs)}`,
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

/** What the colors mean. */
function drawLegend({ ctx, palette }: EdgeFrame): void {
  const dot = (color: string) => (x: number, y: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  };
  const item = (color: string, text: string) => ({ text, markWidth: 6.4, paintMark: dot(color) });
  drawLegendRow(
    ctx,
    [
      item(palette.request, 'visitor'),
      item(palette.served, 'from a copy'),
      item(palette.balancer, 'from the origin'),
      item(palette.warm, 'old version'),
      item(palette.dropped, 'lost'),
    ],
    { left: LEFT, right: RIGHT, y: LEGEND_Y, font: SMALL_FONT, color: palette.mist },
  );
}
