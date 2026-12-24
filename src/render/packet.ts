/**
 * Packets: requests as glowing particles. A travelling packet eases along a
 * link with a short fading trail; a finished one leaves a widening ring; a
 * rejected one sinks and fades. Positions come in as stage progress (0 to 1),
 * which the scene blends between two sim ticks with {@link blendProgress}.
 */
import { bezierPoint, settleEase, travelEase, type Curve, type Point } from './geometry';

/** Radius of a packet dot in design units; its glow reaches further. */
export const PACKET_RADIUS = 3.4;
/** Trail dots behind each packet, and the gap between them in stage progress. */
const TRAIL_DOTS = 3;
const TRAIL_GAP = 0.035;
/** Head glow; only the head glows so many packets stay cheap to draw. */
const HEAD_GLOW = 12;
/** A new packet fades in over this much of its first stage. */
const FADE_IN_SPAN = 1 / 6;
/** How far a finished-request ring widens past the node edge. */
const BURST_GROWTH = 6;
/** How far a dropped packet sinks below the node, and its sideways spread. */
const FALL_DISTANCE = 16;
const FALL_SPREAD = 10;

/** Anything with an id, a stage and progress through it. */
export interface StagedPacket {
  readonly id: number;
  readonly stage: string;
  readonly progress: number;
}

/**
 * Progress of a packet blended between two ticks. A packet that changed stage
 * between them is shown at its new stage, since mixing two stages' progress
 * would teleport it backwards along the link.
 */
export function blendProgress(
  previous: StagedPacket | undefined,
  current: StagedPacket,
  alpha: number,
): number {
  if (!previous || previous.stage !== current.stage) return current.progress;
  return previous.progress + (current.progress - previous.progress) * alpha;
}

/** Indexes the previous tick's packets by id, for {@link blendProgress}. */
export function packetsById<P extends StagedPacket>(packets: readonly P[]): Map<number, P> {
  return new Map(packets.map((packet) => [packet.id, packet]));
}

/** A glowing dot with a short fading trail, eased along `curve`. `size` scales the dot. */
export function drawTravelling(
  ctx: CanvasRenderingContext2D,
  curve: Curve,
  progress: number,
  color: string,
  size = 1,
): void {
  drawTravellingOn(ctx, (t) => bezierPoint(curve, t), progress, color, size);
}

/** Like {@link drawTravelling}, for a path that isn't a bezier: `pointAt` maps 0..1 to a place. */
export function drawTravellingOn(
  ctx: CanvasRenderingContext2D,
  pointAt: (t: number) => Point,
  progress: number,
  color: string,
  size = 1,
): void {
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  for (let dot = TRAIL_DOTS; dot >= 0; dot -= 1) {
    const t = progress - dot * TRAIL_GAP;
    if (t < 0) continue;
    const point = pointAt(travelEase(t));
    const strength = 1 - dot / (TRAIL_DOTS + 1);
    ctx.globalAlpha = strength * Math.min(1, progress / FADE_IN_SPAN);
    ctx.shadowBlur = dot === 0 ? HEAD_GLOW : 0;
    ctx.beginPath();
    ctx.arc(point.x, point.y, PACKET_RADIUS * size * (0.55 + 0.45 * strength), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
}

/** A finished request: a soft ring that widens and fades around a node. */
export function drawBurst(
  ctx: CanvasRenderingContext2D,
  at: Point,
  nodeRadius: number,
  progress: number,
  color: string,
): void {
  ctx.globalAlpha = (1 - progress) * 0.8;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(at.x, at.y, nodeRadius + 2 + settleEase(progress) * BURST_GROWTH, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** A rejected request sinks a little below `at` and fades, instead of popping away. */
export function drawFall(
  ctx: CanvasRenderingContext2D,
  at: Point,
  nodeRadius: number,
  id: number,
  progress: number,
  color: string,
): void {
  // Spread drops sideways by id so several at once don't stack on one spot.
  const drift = ((id * 37) % (FALL_SPREAD * 2 + 1)) - FALL_SPREAD;
  ctx.globalAlpha = 1 - progress;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = HEAD_GLOW * 0.8;
  ctx.beginPath();
  ctx.arc(
    at.x + drift * progress,
    at.y + nodeRadius + 4 + progress * FALL_DISTANCE,
    PACKET_RADIUS * (1 - progress * 0.4),
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
}
