/**
 * The traffic on the design board: a glow along every cable that is wider the
 * more requests it carries, and requests as dots running along it. Cables and
 * components are not canvas but SVG and HTML, so this only draws what moves
 * between them, on the cables' own live curves.
 */
import type { DotStage, TrafficDot, TrafficSnapshot } from '../../sim/models/designTraffic';
import { bezierPoint, easeToward, settleEase, strokeCurve, type Curve } from '../geometry';
import { blendProgress, drawTravelling, packetsById } from '../packet';
import type { RenderPalette } from '../palette';

/** Width of the glow on a cable that carries nearly nothing, and what full traffic adds. */
const FLOW_WIDTH = { base: 2, extra: 10 };
const FLOW_ALPHA = 0.2;
const FLOW_EASE_MS = 350;
/** How far a refused request bounces back, as a share of its cable. */
const BOUNCE_SHARE = 0.24;
const BOUNCE_RADIUS = 3.6;

/** Eased glow widths by link, kept between frames. */
export type BoardVisuals = Map<string, number>;

/** What one frame of the board's traffic needs. */
export interface BoardFrame {
  readonly previous: TrafficSnapshot;
  readonly current: TrafficSnapshot;
  /** Position between the two snapshots, 0 to 1. */
  readonly alpha: number;
  readonly frameMs: number;
  /** The live curve of a cable, or undefined once it is gone. */
  curveOf(link: string): Curve | undefined;
  /** Side of a component, so that refused requests bounce off its edge. */
  readonly partSize: number;
  readonly palette: RenderPalette;
  readonly visuals: BoardVisuals;
  /** Reduced motion: only the glow, no dots. */
  readonly calm: boolean;
}

/** How wide a cable glows, from 0 to 1, for its share of all requests. */
export function flowShare(rate: number, traffic: number): number {
  // The root keeps thin streams visible next to the main one.
  return traffic > 0 ? Math.sqrt(Math.min(1, rate / traffic)) : 0;
}

/**
 * How far along its cable a refused request is, `progress` through its
 * bounce: it starts at the edge of the component that refused it.
 */
export function bouncePosition(curve: Curve, partSize: number, progress: number): number {
  const [from, , , to] = curve;
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const edge = Math.min(0.5, (partSize * 0.55) / length);
  return Math.max(0, 1 - edge - settleEase(progress) * BOUNCE_SHARE);
}

function drawFlows(ctx: CanvasRenderingContext2D, frame: BoardFrame): void {
  const { current, visuals, frameMs, palette } = frame;
  ctx.strokeStyle = palette.request;
  ctx.lineCap = 'round';
  ctx.globalAlpha = FLOW_ALPHA;
  for (const id of new Set([...visuals.keys(), ...current.linkRates.keys()])) {
    const curve = frame.curveOf(id);
    if (!curve) {
      visuals.delete(id);
      continue;
    }
    const target = flowShare(current.linkRates.get(id) ?? 0, current.traffic);
    const share = easeToward(visuals.get(id) ?? 0, target, frameMs, FLOW_EASE_MS);
    visuals.set(id, share);
    if (share < 0.01) continue;
    ctx.lineWidth = FLOW_WIDTH.base + FLOW_WIDTH.extra * share;
    strokeCurve(ctx, curve);
  }
  ctx.globalAlpha = 1;
}

/** A refused request: it bounces off the component, back the way it came, and fades. */
function drawBounce(
  ctx: CanvasRenderingContext2D,
  curve: Curve,
  partSize: number,
  progress: number,
  color: string,
): void {
  const { x, y } = bezierPoint(curve, bouncePosition(curve, partSize, progress));
  ctx.globalAlpha = 1 - progress ** 2;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(x, y, BOUNCE_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

/** Whether a stage has something to show; finished dots just disappear into the component. */
const isVisible = (stage: DotStage) => stage !== 'done';

/** Two ticks of a dot can only be blended while it stays on the same cable. */
function progressOf(before: TrafficDot | undefined, dot: TrafficDot, alpha: number): number {
  return blendProgress(before?.link === dot.link ? before : undefined, dot, alpha);
}

/** Paints one frame of traffic. */
export function drawBoardTraffic(ctx: CanvasRenderingContext2D, frame: BoardFrame): void {
  drawFlows(ctx, frame);
  if (frame.calm) return;
  const { previous, current, alpha, palette, partSize } = frame;
  const before = packetsById(previous.dots);
  for (const dot of current.dots) {
    const curve = isVisible(dot.stage) ? frame.curveOf(dot.link) : undefined;
    if (!curve) continue;
    const progress = progressOf(before.get(dot.id), dot, alpha);
    if (dot.stage === 'failed') drawBounce(ctx, curve, partSize, progress, palette.dropped);
    else {
      const color = dot.type === 'read' ? palette.request : palette.balancer;
      drawTravelling(ctx, curve, progress, color, 1.1);
    }
  }
}
