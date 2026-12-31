/**
 * Geometry and easing shared by every canvas scene: points, the curved cable
 * between two nodes, the ease packets travel with, frame-rate independent
 * smoothing, and fitting a fixed design space into whatever canvas we get.
 *
 * Scenes are laid out in their own design space (say 360 x 260) and scaled to
 * fit, so layout numbers stay readable and the drawing code never deals with
 * real pixel sizes.
 */

import { clamp } from '../sim/math';

/** A point in design space. */
export interface Point {
  x: number;
  y: number;
}

/** A cubic bezier as its four control points. */
export type Curve = readonly [Point, Point, Point, Point];

/**
 * The cable between two nodes: leaves `from` horizontally and arrives at `to`
 * horizontally, which reads as a calm S-bend rather than a straight wire.
 */
export function linkCurve(from: Point, to: Point): Curve {
  const midX = (from.x + to.x) / 2;
  return [from, { x: midX, y: from.y }, { x: midX, y: to.y }, to];
}

/** Point at `t` (0 to 1) along a cubic bezier. */
export function bezierPoint([p0, p1, p2, p3]: Curve, t: number): Point {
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

/** Clamps `value` into [0, 1]. */
export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/** Linear blend from `from` to `to`. */
export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/** Packets speed up off a node and settle into the next one (ease in-out cubic). */
export function travelEase(t: number): number {
  const clamped = clamp01(t);
  return clamped < 0.5 ? 4 * clamped ** 3 : 1 - (-2 * clamped + 2) ** 3 / 2;
}

/** Fast start, soft landing (ease out cubic). Used for rings and fades. */
export function settleEase(t: number): number {
  return 1 - (1 - clamp01(t)) ** 3;
}

/**
 * Moves `current` toward `target` by an exponential step, so the result is
 * the same whether the display runs at 60 or 120 Hz. `timeConstantMs` is how
 * calm the motion is: after that long, about 63% of the gap has closed.
 */
export function easeToward(
  current: number,
  target: number,
  frameMs: number,
  timeConstantMs: number,
): number {
  return current + (target - current) * (1 - Math.exp(-frameMs / timeConstantMs));
}

/** How a design space maps onto a canvas: uniform scale, centered. */
export interface SceneFit {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** Fits a `sceneWidth` x `sceneHeight` design space into a canvas, centered. */
export function fitScene(
  width: number,
  height: number,
  sceneWidth: number,
  sceneHeight: number,
): SceneFit {
  const scale = Math.min(width / sceneWidth, height / sceneHeight);
  return {
    scale,
    offsetX: (width - sceneWidth * scale) / 2,
    offsetY: (height - sceneHeight * scale) / 2,
  };
}

/** Strokes a curve as one path in the context's current style. */
export function strokeCurve(ctx: CanvasRenderingContext2D, [p0, p1, p2, p3]: Curve): void {
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
  ctx.stroke();
}
