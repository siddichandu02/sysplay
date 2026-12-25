/**
 * Drawing for the load balancing lesson. The client and balancer sit on the
 * left, four servers stack on the right (the last one is a bigger machine,
 * drawn bigger), and a strip along the bottom charts p99 latency against the
 * lesson's target. Everything is laid out in a fixed 400 x 310 design space
 * and scaled to fit, like the mini cluster scene.
 *
 * Heavy requests fly as larger dots, so the learner can watch one land on a
 * busy server and see the queue behind it grow. A slowed server wears a slow,
 * turning dashed ring in the warm color; a dead one dims and cracks.
 */
import { drawChart } from '../chart';
import { easeToward, fitScene, linkCurve, type Point } from '../geometry';
import { drawLink } from '../link';
import { drawCrack, drawHoverRing, drawLoadGlow, drawNode, NODE_RADIUS } from '../node';
import { blendProgress, drawBurst, drawFall, drawTravelling, packetsById } from '../packet';
import type { RenderPalette } from '../palette';
import { drawQueue, levelColor, QUEUE_HEIGHT, WARM_LEVEL } from '../queue';
import { niceCeiling, type Series } from '../series';
import type { LbSnapshot, Strategy } from '../../sim/models/loadBalancer';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const BALANCER_SCENE_WIDTH = 400;
export const BALANCER_SCENE_HEIGHT = 310;

const CLIENT: Point = { x: 38, y: 112 };
const BALANCER: Point = { x: 150, y: 112 };
/** Server centers. The last is the big machine, so it gets more room. */
export const BALANCER_SERVERS: readonly Point[] = [
  { x: 270, y: 30 },
  { x: 270, y: 84 },
  { x: 270, y: 138 },
  { x: 270, y: 200 },
];
/** The big server's radius as a multiple of a standard node. */
const BIG_SCALE = 1.4;
/** Index of the big server in {@link BALANCER_SERVERS}. */
export const BIG_SERVER = 3;

/** The p99 strip along the bottom. */
const CHART = { x: 24, y: 252, width: 300, height: 46 };
/** The target's label sits past the chart's right edge, so the line never runs through it. */
const TARGET_LABEL_GAP = 8;
const CHART_TITLE_GAP = 8;
/** Headroom over the target, so the target line never sits on the top edge. */
const CHART_TARGET_HEADROOM = 1.25;
const CHART_TOP_EASE_MS = 600;

const QUEUE_GAP = 12;
const LABEL_X_GAP = 14;
const LIFE_EASE_MS = 420;
const LOAD_EASE_MS = 260;
const SLOW_EASE_MS = 500;
/** Heavy requests fly this much bigger than light ones. */
const HEAVY_PACKET_SIZE = 1.6;
/** One turn of a slow server's dashed ring, in ms. Deliberately sluggish. */
const SLOW_RING_TURN_MS = 9000;
const GLOW_PULSE_HZ = { calm: 0.8, frantic: 1.2 };
const LABEL_FONT = '500 11px "Figtree Variable", system-ui, sans-serif';
const SMALL_FONT = '500 10px "Figtree Variable", system-ui, sans-serif';

/** What the balancer label says under each strategy. */
export const STRATEGY_LABELS: Record<Strategy, string> = {
  'round-robin': 'round robin',
  'least-connections': 'least connections',
  weighted: 'weighted round robin',
};

/** Display name of each server, also used for hotspot labels. */
export const BALANCER_SERVER_NAMES: readonly string[] = BALANCER_SERVERS.map((_, index) =>
  index === BIG_SERVER ? 'big server' : `server ${index + 1}`,
);

/** Radius of server `index`. */
export function serverRadius(index: number): number {
  return index === BIG_SERVER ? NODE_RADIUS * BIG_SCALE : NODE_RADIUS;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface BalancerVisuals {
  life: number[];
  load: number[];
  slow: number[];
  /** Server under the pointer or keyboard focus, or -1. */
  hovered: number;
  clockMs: number;
  /** The chart's top value, eased so rescaling glides. */
  chartTop: number;
}

/** Fresh visuals for healthy, idle servers. */
export function createBalancerVisuals(count: number, targetMs: number): BalancerVisuals {
  return {
    life: Array.from({ length: count }, () => 1),
    load: Array.from({ length: count }, () => 0),
    slow: Array.from({ length: count }, () => 0),
    hovered: -1,
    clockMs: 0,
    chartTop: niceCeiling(targetMs * CHART_TARGET_HEADROOM),
  };
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateBalancerVisuals(
  visuals: BalancerVisuals,
  snapshot: LbSnapshot,
  p99: Series,
  targetMs: number,
  frameMs: number,
): void {
  visuals.clockMs += frameMs;
  snapshot.servers.forEach((server, index) => {
    visuals.life[index] = easeToward(
      visuals.life[index] ?? 1,
      server.up ? 1 : 0,
      frameMs,
      LIFE_EASE_MS,
    );
    visuals.load[index] = easeToward(visuals.load[index] ?? 0, server.load, frameMs, LOAD_EASE_MS);
    visuals.slow[index] = easeToward(
      visuals.slow[index] ?? 0,
      server.slow ? 1 : 0,
      frameMs,
      SLOW_EASE_MS,
    );
  });
  const top = niceCeiling(Math.max(p99.max(), targetMs * CHART_TARGET_HEADROOM));
  visuals.chartTop = easeToward(visuals.chartTop, top, frameMs, CHART_TOP_EASE_MS);
}

/** Everything one frame needs. */
export interface BalancerFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: LbSnapshot;
  current: LbSnapshot;
  alpha: number;
  visuals: BalancerVisuals;
  palette: RenderPalette;
  p99: Series;
  /** Chart scroll toward the next sample, 0 to 1. */
  scroll: number;
  /** The latency target drawn as a dashed line, in ms. */
  targetMs: number;
  /** Flying packets, breathing and sloshing; off for reduced motion. */
  animate: boolean;
}

/** Formats a latency for the chart: "850 ms" or "2.5 s". */
export function formatLatency(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;
}

/** Paints one frame of the load balancer scene. */
export function drawBalancerScene(frame: BalancerFrame): void {
  const { ctx, width, height, visuals, palette, animate } = frame;
  const { scale, offsetX, offsetY } = fitScene(
    width,
    height,
    BALANCER_SCENE_WIDTH,
    BALANCER_SCENE_HEIGHT,
  );
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  drawLink(ctx, linkCurve(CLIENT, BALANCER), palette.line);
  BALANCER_SERVERS.forEach((server, index) => {
    drawLink(ctx, linkCurve(BALANCER, server), palette.line, visuals.life[index] ?? 1);
  });
  if (animate) drawPackets(frame);

  const { clockMs } = visuals;
  drawNode(ctx, { at: CLIENT, color: palette.request, palette, clockMs, animate });
  drawNode(ctx, { at: BALANCER, color: palette.balancer, palette, clockMs, animate });
  BALANCER_SERVERS.forEach((point, index) => drawServer(frame, point, index));
  drawLabels(frame);
  drawLatencyStrip(frame);

  ctx.restore();
}

function drawPackets({ ctx, previous, current, alpha, palette }: BalancerFrame): void {
  const before = packetsById(previous.packets);
  for (const packet of current.packets) {
    const progress = blendProgress(before.get(packet.id), packet, alpha);
    const server = BALANCER_SERVERS[packet.server];
    const size = packet.heavy ? HEAVY_PACKET_SIZE : 1;
    const radius = serverRadius(packet.server);
    switch (packet.stage) {
      case 'ingress':
        drawTravelling(ctx, linkCurve(CLIENT, BALANCER), progress, palette.request, size);
        break;
      case 'egress':
        if (server) {
          drawTravelling(ctx, linkCurve(BALANCER, server), progress, palette.request, size);
        }
        break;
      case 'served':
        if (server) drawBurst(ctx, server, radius, progress, palette.served);
        break;
      case 'dropped':
        drawFall(ctx, server ?? BALANCER, radius, packet.id, progress, palette.dropped);
        break;
      case 'queued':
        break;
    }
  }
}

function drawServer(frame: BalancerFrame, at: Point, index: number): void {
  const { ctx, visuals, palette, animate } = frame;
  const life = visuals.life[index] ?? 1;
  const load = visuals.load[index] ?? 0;
  const slow = visuals.slow[index] ?? 0;
  const radius = serverRadius(index);
  const { clockMs } = visuals;

  if (load > WARM_LEVEL && life > 0.5) {
    const urgency = (load - WARM_LEVEL) / (1 - WARM_LEVEL);
    const pulseHz = GLOW_PULSE_HZ.calm + (GLOW_PULSE_HZ.frantic - GLOW_PULSE_HZ.calm) * urgency;
    const glowColor = levelColor(load, palette);
    drawLoadGlow(
      ctx,
      at,
      glowColor,
      (load - WARM_LEVEL) * 0.7,
      clockMs,
      animate ? pulseHz : 0,
      radius,
    );
  }
  if (visuals.hovered === index) drawHoverRing(ctx, at, palette.ink, radius);

  drawNode(ctx, {
    at,
    color: palette.served,
    palette,
    life,
    radius,
    clockMs,
    phase: index * 0.7,
    animate,
  });
  if (slow > 0.02) drawSlowRing(ctx, at, radius, slow * life, palette.warm, animate ? clockMs : 0);

  const queueHeight = index === BIG_SERVER ? QUEUE_HEIGHT * 1.25 : QUEUE_HEIGHT;
  drawQueue(ctx, {
    at: { x: at.x + radius + QUEUE_GAP, y: at.y - queueHeight / 2 },
    level: load,
    height: queueHeight,
    palette,
    clockMs,
    opacity: 0.25 + 0.75 * life,
    animate,
  });
  drawCrack(ctx, at, 1 - life, palette.dropped);
}

/** A dashed ring that turns slowly: this server is struggling. */
function drawSlowRing(
  ctx: CanvasRenderingContext2D,
  at: Point,
  radius: number,
  strength: number,
  color: string,
  clockMs: number,
): void {
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(((clockMs % SLOW_RING_TURN_MS) / SLOW_RING_TURN_MS) * Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85 * strength;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, radius + 3.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawLabels({ ctx, palette, visuals, current }: BalancerFrame): void {
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.mist;
  ctx.fillText('client', CLIENT.x, CLIENT.y + NODE_RADIUS + 17);
  ctx.fillText('load balancer', BALANCER.x, BALANCER.y + NODE_RADIUS + 17);
  ctx.fillStyle = palette.balancer;
  ctx.fillText(STRATEGY_LABELS[current.strategy], BALANCER.x, BALANCER.y + NODE_RADIUS + 32);

  ctx.textAlign = 'left';
  BALANCER_SERVERS.forEach((point, index) => {
    const server = current.servers[index];
    const x = point.x + serverRadius(index) + QUEUE_GAP + LABEL_X_GAP;
    ctx.globalAlpha = 0.5 + 0.5 * (visuals.life[index] ?? 1);
    ctx.font = readableFont(ctx, LABEL_FONT);
    ctx.fillStyle = palette.ink;
    ctx.fillText(BALANCER_SERVER_NAMES[index] ?? '', x, point.y - 1);
    ctx.font = readableFont(ctx, SMALL_FONT);
    const [note, color] = serverNote(server, index, palette);
    ctx.fillStyle = color;
    ctx.fillText(note, x, point.y + 12);
  });
  ctx.globalAlpha = 1;
}

/** The small line under a server's name: its state, or its size. */
function serverNote(
  server: LbSnapshot['servers'][number] | undefined,
  index: number,
  palette: RenderPalette,
): [string, string] {
  if (!server?.up) return ['down', palette.dropped];
  if (server.slow) return ['slowed down', palette.warm];
  const size = index === BIG_SERVER ? `${server.weight}x speed` : '1x speed';
  return [size, palette.mist];
}

function drawLatencyStrip({ ctx, p99, visuals, palette, scroll, targetMs }: BalancerFrame): void {
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.fillText('p99 latency', CHART.x, CHART.y - CHART_TITLE_GAP);
  drawChart(ctx, {
    rect: CHART,
    lines: [{ series: p99, color: palette.balancer }],
    top: visuals.chartTop,
    scroll,
    palette,
    threshold: { value: targetMs, label: '' },
    format: formatLatency,
  });
  const top = visuals.chartTop;
  if (targetMs <= top) {
    const y = CHART.y + CHART.height - (targetMs / top) * CHART.height;
    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.fillStyle = palette.dropped;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('target', CHART.x + CHART.width + TARGET_LABEL_GAP, y - 6);
    ctx.fillText(formatLatency(targetMs), CHART.x + CHART.width + TARGET_LABEL_GAP, y + 6);
    ctx.textBaseline = 'alphabetic';
  }
}
