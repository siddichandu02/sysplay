/**
 * Drawing for the mini cluster (the home hero and the first lesson). Lays the system out in a fixed
 * 360 x 260 design space, scaled to fit the canvas, and paints one frame from
 * two mini cluster snapshots blended by `alpha`. The pieces themselves
 * (nodes, links, packets, queues) come from `src/render/`; this file only
 * decides where they go and what state they show.
 *
 * Visual state that should glide rather than jump (a server dying, a queue
 * filling) lives in {@link SceneVisuals} and eases toward the sim's values a
 * little each frame.
 */
import { easeToward, fitScene, linkCurve, type Point } from '../geometry';
import { drawLink } from '../link';
import { drawCrack, drawHoverRing, drawLoadGlow, drawNode, NODE_RADIUS } from '../node';
import { blendProgress, drawBurst, drawFall, drawTravelling, packetsById } from '../packet';
import type { RenderPalette } from '../palette';
import { drawQueue, levelColor, QUEUE_HEIGHT, WARM_LEVEL } from '../queue';
import type { MiniSnapshot } from '../../sim/models/miniCluster';
import { canvasFont } from '../fonts';

/** Size of the design space the layout is drawn in. */
export const SCENE_WIDTH = 360;
export const SCENE_HEIGHT = 260;

/** Where the client, the balancer and the servers sit in the design space. */
export const CLIENT: Point = { x: 40, y: 130 };
export const BALANCER: Point = { x: 160, y: 130 };
export const SERVERS: readonly Point[] = [
  { x: 292, y: 52 },
  { x: 292, y: 130 },
  { x: 292, y: 208 },
];

/** Queue tube sits this far right of its server's center. */
const QUEUE_OFFSET_X = 32;
/** Time constants (ms) for visual easing: higher is calmer. */
const LIFE_EASE_MS = 420;
const LOAD_EASE_MS = 260;
/** Glow pulse rate at the warm threshold and at a full queue. */
const GLOW_PULSE_HZ = { calm: 0.8, frantic: 1.2 };
/** Gap between a node's edge and its label baseline. */
const LABEL_GAP = 17;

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

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateVisuals(visuals: SceneVisuals, snapshot: MiniSnapshot, frameMs: number) {
  visuals.clockMs += frameMs;
  snapshot.servers.forEach((server, index) => {
    const life = visuals.life[index] ?? 1;
    const load = visuals.load[index] ?? 0;
    visuals.life[index] = easeToward(life, server.up ? 1 : 0, frameMs, LIFE_EASE_MS);
    visuals.load[index] = easeToward(load, server.load, frameMs, LOAD_EASE_MS);
  });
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
  palette: RenderPalette;
  /** Flying packets, breathing and sloshing; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the cluster. */
export function drawScene(frame: SceneFrame): void {
  const { ctx, width, height, visuals, palette, animate } = frame;
  const { scale, offsetX, offsetY } = fitScene(width, height, SCENE_WIDTH, SCENE_HEIGHT);
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  drawLink(ctx, linkCurve(CLIENT, BALANCER), palette.line);
  SERVERS.forEach((server, index) => {
    drawLink(ctx, linkCurve(BALANCER, server), palette.line, visuals.life[index] ?? 1);
  });
  if (animate) drawPackets(frame);

  const { clockMs } = visuals;
  drawNode(ctx, { at: CLIENT, color: palette.request, palette, clockMs, animate });
  drawNode(ctx, { at: BALANCER, color: palette.balancer, palette, clockMs, animate });
  SERVERS.forEach((point, index) => drawServer(frame, point, index));
  drawLabels(frame);

  ctx.restore();
}

function drawPackets({ ctx, previous, current, alpha, palette }: SceneFrame): void {
  const before = packetsById(previous.packets);
  for (const packet of current.packets) {
    const progress = blendProgress(before.get(packet.id), packet, alpha);
    const server = SERVERS[packet.server];
    switch (packet.stage) {
      case 'ingress':
        drawTravelling(ctx, linkCurve(CLIENT, BALANCER), progress, palette.request);
        break;
      case 'egress':
        if (server) drawTravelling(ctx, linkCurve(BALANCER, server), progress, palette.request);
        break;
      case 'served':
        if (server) drawBurst(ctx, server, NODE_RADIUS, progress, palette.served);
        break;
      case 'dropped':
        drawFall(ctx, server ?? BALANCER, NODE_RADIUS, packet.id, progress, palette.dropped);
        break;
      case 'queued':
        // Waiting requests are shown by the queue tube's level.
        break;
    }
  }
}

/** A server: warning glow under load, hover ring, node, queue tube and crack. */
function drawServer(frame: SceneFrame, at: Point, index: number): void {
  const { ctx, visuals, palette, animate } = frame;
  const life = visuals.life[index] ?? 1;
  const load = visuals.load[index] ?? 0;
  const { clockMs } = visuals;

  if (load > WARM_LEVEL && life > 0.5) {
    // Pulse faster the fuller the queue gets.
    const urgency = (load - WARM_LEVEL) / (1 - WARM_LEVEL);
    const pulseHz = GLOW_PULSE_HZ.calm + (GLOW_PULSE_HZ.frantic - GLOW_PULSE_HZ.calm) * urgency;
    const strength = (load - WARM_LEVEL) * 0.7;
    drawLoadGlow(ctx, at, levelColor(load, palette), strength, clockMs, animate ? pulseHz : 0);
  }
  if (visuals.hovered === index) drawHoverRing(ctx, at, palette.ink);

  drawNode(ctx, {
    at,
    color: palette.served,
    palette,
    life,
    clockMs,
    phase: index * 0.7,
    animate,
  });
  drawQueue(ctx, {
    at: { x: at.x + QUEUE_OFFSET_X, y: at.y - QUEUE_HEIGHT / 2 },
    level: load,
    palette,
    clockMs,
    opacity: 0.25 + 0.75 * life,
    animate,
  });
  drawCrack(ctx, at, 1 - life, palette.dropped);
}

function drawLabels({ ctx, palette, visuals }: SceneFrame): void {
  ctx.font = canvasFont(500, 11);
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
