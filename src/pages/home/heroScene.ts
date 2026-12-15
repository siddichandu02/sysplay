/**
 * Drawing for the home page's live cluster. Lays the system out in a fixed
 * 360 x 260 design space, scaled to fit the canvas, and paints one frame from
 * two mini cluster snapshots blended by `alpha`.
 *
 * Visual state that should glide rather than jump (a server dying, a queue
 * filling) lives in {@link SceneVisuals} and eases toward the sim's values a
 * little each frame.
 */
import type { MiniPacket, MiniSnapshot } from '../../sim/models/miniCluster';

/** A point in design space. */
export interface Point {
  x: number;
  y: number;
}

/** Size of the design space the layout is drawn in. */
export const SCENE_WIDTH = 360;
export const SCENE_HEIGHT = 260;

export const CLIENT: Point = { x: 40, y: 130 };
export const BALANCER: Point = { x: 160, y: 130 };
export const SERVERS: readonly Point[] = [
  { x: 292, y: 52 },
  { x: 292, y: 130 },
  { x: 292, y: 208 },
];

const NODE_RADIUS = 18;
const PACKET_RADIUS = 3.4;
/** Trail dots behind each packet, and the gap between them in stage progress. */
const TRAIL_DOTS = 3;
const TRAIL_GAP = 0.035;
/** Queue tube beside each server. */
const QUEUE_OFFSET_X = 32;
const QUEUE_WIDTH = 7;
const QUEUE_HEIGHT = 34;
/** Time constants (ms) for visual easing: higher is calmer. */
const LIFE_EASE_MS = 420;
const LOAD_EASE_MS = 260;
/** Load above which a server starts to glow as a warning. */
const HOT_LOAD = 0.5;
const BREATH_PERIOD_MS = 4800;
/** How far a served burst ring widens; kept small so it clears the label. */
const BURST_GROWTH = 6;
/** Gap between a node's edge and its label baseline. */
const LABEL_GAP = 17;

/** Theme colors the scene paints with, read from CSS variables. */
export interface ScenePalette {
  request: string;
  served: string;
  dropped: string;
  balancer: string;
  warm: string;
  ink: string;
  mist: string;
  line: string;
  base: string;
  raised: string;
}

/** Reads the current theme's colors from the document. */
export function readPalette(): ScenePalette {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    request: read('--sp-networking'),
    served: read('--sp-storage'),
    dropped: read('--sp-consensus'),
    balancer: read('--sp-messaging'),
    warm: read('--sp-caching'),
    ink: read('--sp-ink'),
    mist: read('--sp-mist'),
    line: read('--sp-line-strong'),
    base: read('--sp-base'),
    raised: read('--sp-base-raised'),
  };
}

/** Per-server values that ease toward the sim each frame. */
export interface SceneVisuals {
  /** 1 = running, 0 = dead; drives fade and the crack. */
  life: number[];
  load: number[];
  /** Server under the pointer or keyboard focus, or -1. */
  hovered: number;
  /** Milliseconds of animation time, for breathing. */
  clockMs: number;
}

/** Fresh visuals for a cluster with `count` healthy, idle servers. */
export function createVisuals(count: number): SceneVisuals {
  return {
    life: Array.from({ length: count }, () => 1),
    load: Array.from({ length: count }, () => 0),
    hovered: -1,
    clockMs: 0,
  };
}

/** Moves `current` toward `target`, frame-rate independent. */
function ease(current: number, target: number, frameMs: number, timeConstantMs: number): number {
  return current + (target - current) * (1 - Math.exp(-frameMs / timeConstantMs));
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateVisuals(visuals: SceneVisuals, snapshot: MiniSnapshot, frameMs: number) {
  visuals.clockMs += frameMs;
  snapshot.servers.forEach((server, index) => {
    visuals.life[index] = ease(visuals.life[index] ?? 1, server.up ? 1 : 0, frameMs, LIFE_EASE_MS);
    visuals.load[index] = ease(visuals.load[index] ?? 0, server.load, frameMs, LOAD_EASE_MS);
  });
}

/** The cable between two nodes, as cubic bezier control points. */
function linkCurve(from: Point, to: Point): [Point, Point, Point, Point] {
  const midX = (from.x + to.x) / 2;
  return [from, { x: midX, y: from.y }, { x: midX, y: to.y }, to];
}

/** Point at `t` (0 to 1) along a cubic bezier. */
export function bezierPoint([p0, p1, p2, p3]: [Point, Point, Point, Point], t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/** Packets speed up off a node and settle into the next one. */
export function travelEase(t: number): number {
  const clamped = Math.min(Math.max(t, 0), 1);
  return clamped < 0.5 ? 4 * clamped ** 3 : 1 - (-2 * clamped + 2) ** 3 / 2;
}

/**
 * Progress of a packet blended between two ticks. A packet that changed
 * stage between them is shown at its new stage, since mixing two stages'
 * progress would teleport it.
 */
export function blendProgress(
  previous: MiniPacket | undefined,
  current: MiniPacket,
  alpha: number,
): number {
  if (!previous || previous.stage !== current.stage) return current.progress;
  return previous.progress + (current.progress - previous.progress) * alpha;
}

/** Transform that fits the design space into the canvas, centered. */
export function fitScene(width: number, height: number) {
  const scale = Math.min(width / SCENE_WIDTH, height / SCENE_HEIGHT);
  return {
    scale,
    offsetX: (width - SCENE_WIDTH * scale) / 2,
    offsetY: (height - SCENE_HEIGHT * scale) / 2,
  };
}

/** Everything one frame needs. */
export interface SceneFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: MiniSnapshot;
  current: MiniSnapshot;
  alpha: number;
  visuals: SceneVisuals;
  palette: ScenePalette;
  /** Draw flowing packets; off for reduced motion. */
  showPackets: boolean;
}

/** Paints one frame of the cluster. */
export function drawScene(frame: SceneFrame): void {
  const { ctx, width, height } = frame;
  const { scale, offsetX, offsetY } = fitScene(width, height);
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  drawLinks(frame);
  if (frame.showPackets) drawPackets(frame);
  drawNode(ctx, CLIENT, frame.palette.request, frame, 1);
  drawNode(ctx, BALANCER, frame.palette.balancer, frame, 1);
  SERVERS.forEach((point, index) => drawServer(frame, point, index));
  drawLabels(frame);

  ctx.restore();
}

function drawLinks({ ctx, visuals, palette }: SceneFrame): void {
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = palette.line;
  strokeCurve(ctx, linkCurve(CLIENT, BALANCER));
  SERVERS.forEach((server, index) => {
    // A link to a dead server fades out with it.
    ctx.globalAlpha = 0.25 + 0.75 * (visuals.life[index] ?? 1);
    strokeCurve(ctx, linkCurve(BALANCER, server));
  });
  ctx.globalAlpha = 1;
}

function strokeCurve(
  ctx: CanvasRenderingContext2D,
  [p0, p1, p2, p3]: [Point, Point, Point, Point],
) {
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
  ctx.stroke();
}

function drawPackets(frame: SceneFrame): void {
  const { ctx, previous, current, alpha, palette } = frame;
  const before = new Map(previous.packets.map((packet) => [packet.id, packet]));

  for (const packet of current.packets) {
    const progress = blendProgress(before.get(packet.id), packet, alpha);
    switch (packet.stage) {
      case 'ingress':
        drawTravelling(ctx, linkCurve(CLIENT, BALANCER), progress, palette.request);
        break;
      case 'egress': {
        const target = SERVERS[packet.server];
        if (target) drawTravelling(ctx, linkCurve(BALANCER, target), progress, palette.request);
        break;
      }
      case 'served': {
        const at = SERVERS[packet.server];
        if (at) drawBurst(ctx, at, progress, palette.served);
        break;
      }
      case 'dropped':
        drawFall(ctx, SERVERS[packet.server] ?? BALANCER, packet.id, progress, palette.dropped);
        break;
      case 'queued':
        break;
    }
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
}

/** A glowing dot with a short fading trail, eased along a link. */
function drawTravelling(
  ctx: CanvasRenderingContext2D,
  curve: [Point, Point, Point, Point],
  progress: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  for (let dot = TRAIL_DOTS; dot >= 0; dot -= 1) {
    const t = progress - dot * TRAIL_GAP;
    if (t < 0) continue;
    const point = bezierPoint(curve, travelEase(t));
    const strength = 1 - dot / (TRAIL_DOTS + 1);
    ctx.globalAlpha = strength * Math.min(1, progress * 6);
    ctx.shadowBlur = dot === 0 ? 12 : 0;
    ctx.beginPath();
    ctx.arc(point.x, point.y, PACKET_RADIUS * (0.55 + 0.45 * strength), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A finished request: a soft ring that widens and fades beside the server. */
function drawBurst(ctx: CanvasRenderingContext2D, at: Point, progress: number, color: string) {
  const eased = 1 - (1 - progress) ** 3;
  ctx.globalAlpha = (1 - progress) * 0.8;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(at.x, at.y, NODE_RADIUS + 2 + eased * BURST_GROWTH, 0, Math.PI * 2);
  ctx.stroke();
}

/** A rejected request sinks a little and fades, instead of popping away. */
function drawFall(
  ctx: CanvasRenderingContext2D,
  at: Point,
  id: number,
  progress: number,
  color: string,
): void {
  // Spread drops sideways by id so several at once don't stack.
  const drift = ((id * 37) % 21) - 10;
  ctx.globalAlpha = 1 - progress;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(
    at.x + drift * progress,
    at.y + NODE_RADIUS + 4 + progress * 16,
    PACKET_RADIUS * (1 - progress * 0.4),
    0,
    Math.PI * 2,
  );
  ctx.fill();
}

/** A round node with a soft inner light; it breathes while the page is idle. */
function drawNode(
  ctx: CanvasRenderingContext2D,
  at: Point,
  color: string,
  { visuals, palette, showPackets }: SceneFrame,
  life: number,
  phase = 0,
): void {
  const breath = showPackets
    ? 1 + 0.035 * Math.sin(((visuals.clockMs / BREATH_PERIOD_MS) * 2 + phase) * Math.PI)
    : 1;
  const radius = NODE_RADIUS * breath;
  const fill = ctx.createRadialGradient(at.x, at.y - radius * 0.4, 1, at.x, at.y, radius);
  fill.addColorStop(0, palette.raised);
  fill.addColorStop(1, palette.base);

  ctx.globalAlpha = 0.35 + 0.65 * life;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.globalAlpha *= 0.6;
  ctx.stroke();

  ctx.globalAlpha = 0.35 + 0.65 * life;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(at.x, at.y, 4 * (0.6 + 0.4 * life), 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** A server: node, warning glow under load, queue tube, and a crack when dead. */
function drawServer(frame: SceneFrame, at: Point, index: number): void {
  const { ctx, visuals, palette } = frame;
  const life = visuals.life[index] ?? 1;
  const load = visuals.load[index] ?? 0;
  const loadColor =
    load > HOT_LOAD + 0.25 ? palette.dropped : load > HOT_LOAD ? palette.warm : palette.served;

  if (load > HOT_LOAD && life > 0.5) {
    // Pulse faster the fuller the queue gets.
    const pulse = 0.5 + 0.5 * Math.sin(visuals.clockMs / (260 - load * 120));
    const glow = ctx.createRadialGradient(
      at.x,
      at.y,
      NODE_RADIUS * 0.6,
      at.x,
      at.y,
      NODE_RADIUS * 2.2,
    );
    glow.addColorStop(0, loadColor);
    glow.addColorStop(1, 'transparent');
    ctx.globalAlpha = (load - HOT_LOAD) * 0.7 * (0.6 + 0.4 * pulse);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(at.x, at.y, NODE_RADIUS * 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  if (visuals.hovered === index) {
    ctx.strokeStyle = palette.ink;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(at.x, at.y, NODE_RADIUS + 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  drawNode(ctx, at, palette.served, frame, life, index * 0.7);
  drawQueue(ctx, at, load, life, loadColor, palette, visuals.clockMs);
  if (life < 0.98) drawCrack(ctx, at, 1 - life, palette.dropped);
}

/** A small tube that fills like liquid, with a gently moving surface. */
function drawQueue(
  ctx: CanvasRenderingContext2D,
  at: Point,
  load: number,
  life: number,
  color: string,
  palette: ScenePalette,
  clockMs: number,
): void {
  const x = at.x + QUEUE_OFFSET_X;
  const top = at.y - QUEUE_HEIGHT / 2;
  const radius = QUEUE_WIDTH / 2;

  ctx.globalAlpha = 0.25 + 0.75 * life;
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, top, QUEUE_WIDTH, QUEUE_HEIGHT, radius);
  ctx.stroke();

  if (load > 0.01) {
    const level = QUEUE_HEIGHT * Math.min(load, 1);
    const surface = top + QUEUE_HEIGHT - level;
    const wave = Math.sin(clockMs / 300) * Math.min(1.2, level / 6);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, top, QUEUE_WIDTH, QUEUE_HEIGHT, radius);
    ctx.clip();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, surface + wave);
    ctx.quadraticCurveTo(x + QUEUE_WIDTH / 2, surface - wave, x + QUEUE_WIDTH, surface + wave);
    ctx.lineTo(x + QUEUE_WIDTH, top + QUEUE_HEIGHT);
    ctx.lineTo(x, top + QUEUE_HEIGHT);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/** A hairline crack that draws itself across a dying server. */
function drawCrack(ctx: CanvasRenderingContext2D, at: Point, amount: number, color: string) {
  const path: Point[] = [
    { x: -9, y: -12 },
    { x: -2, y: -4 },
    { x: -6, y: 2 },
    { x: 3, y: 7 },
    { x: 1, y: 13 },
  ];
  const visible = Math.max(1, Math.round(amount * (path.length - 1)));
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85 * amount;
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  path.slice(0, visible + 1).forEach((point, step) => {
    const method = step === 0 ? 'moveTo' : 'lineTo';
    ctx[method](at.x + point.x, at.y + point.y);
  });
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawLabels({ ctx, palette, visuals }: SceneFrame): void {
  ctx.font = '500 11px "Figtree Variable", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.mist;
  ctx.fillText('client', CLIENT.x, CLIENT.y + NODE_RADIUS + LABEL_GAP);
  ctx.fillText('load balancer', BALANCER.x, BALANCER.y + NODE_RADIUS + LABEL_GAP);
  SERVERS.forEach((server, index) => {
    ctx.globalAlpha = 0.5 + 0.5 * (visuals.life[index] ?? 1);
    ctx.fillText(`server ${index + 1}`, server.x, server.y + NODE_RADIUS + LABEL_GAP);
  });
  ctx.globalAlpha = 1;
}
