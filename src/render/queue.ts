/**
 * Queues drawn as a small glass tube that fills like liquid. The surface
 * sways gently while there is something in it, and the fill color shifts
 * from calm to warm to alarm as the queue gets close to full.
 */
import { clamp01, type Point } from './geometry';
import type { RenderPalette } from './palette';

/** Size of the queue bar beside a node, in design units. */
export const QUEUE_WIDTH = 7;
export const QUEUE_HEIGHT = 34;
/** Sway period of the liquid surface, in ms (as the argument divisor of sin). */
const WAVE_PERIOD_MS = 300;
/** Tallest the surface wave gets, in design units. */
const WAVE_HEIGHT = 1.2;
/** Fill levels at which the color warms, then turns to alarm. */
export const WARM_LEVEL = 0.5;
export const ALARM_LEVEL = 0.75;

/** How to draw one queue tube. */
export interface QueueStyle {
  /** Top-left corner of the tube. */
  at: Point;
  /** Fill from 0 (empty) to 1 (full). Pass an eased value for smooth filling. */
  level: number;
  palette: RenderPalette;
  clockMs: number;
  /** Fades the whole tube, e.g. when its owner is dead. */
  opacity?: number;
  width?: number;
  height?: number;
  /** False for reduced motion: a flat surface. */
  animate?: boolean;
}

/** The fill color for a level: served, then warm, then dropped. */
export function levelColor(level: number, palette: RenderPalette): string {
  if (level > ALARM_LEVEL) return palette.dropped;
  if (level > WARM_LEVEL) return palette.warm;
  return palette.served;
}

/** Paints a queue tube and its liquid. */
export function drawQueue(ctx: CanvasRenderingContext2D, style: QueueStyle): void {
  const { at, palette, clockMs, opacity = 1, animate = true } = style;
  const width = style.width ?? QUEUE_WIDTH;
  const height = style.height ?? QUEUE_HEIGHT;
  const level = clamp01(style.level);
  const radius = width / 2;

  ctx.globalAlpha = opacity;
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(at.x, at.y, width, height, radius);
  ctx.stroke();

  if (level > 0.01) {
    const depth = height * level;
    const surface = at.y + height - depth;
    // A shallow puddle barely moves; the wave grows with depth up to a cap.
    const wave = animate
      ? Math.sin(clockMs / WAVE_PERIOD_MS) * Math.min(WAVE_HEIGHT, depth / 6)
      : 0;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(at.x, at.y, width, height, radius);
    ctx.clip();
    ctx.fillStyle = levelColor(level, palette);
    ctx.beginPath();
    ctx.moveTo(at.x, surface + wave);
    ctx.quadraticCurveTo(at.x + width / 2, surface - wave, at.x + width, surface + wave);
    ctx.lineTo(at.x + width, at.y + height);
    ctx.lineTo(at.x, at.y + height);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
