/**
 * Gauge: a soft arc dial for one number, such as server utilisation or how
 * close latency is to a challenge's limit. The filled arc changes color as it
 * passes the warm and alarm levels, its tip carries a small glow, and an
 * optional notch marks a target so the learner can see the line not to cross.
 *
 * The gauge draws whatever value it is given; pass a value eased with
 * `easeToward` so the arc sweeps instead of jumping.
 */
import { clamp01, type Point } from './geometry';
import type { RenderPalette } from './palette';
import { levelColor } from './queue';

/** The dial opens at the bottom: 240 degrees of sweep, starting lower left. */
const SWEEP = (Math.PI * 4) / 3;
const START_ANGLE = Math.PI / 2 + (Math.PI * 2 - SWEEP) / 2;
/** Arc thickness as a share of the radius. */
const THICKNESS = 0.16;
const TIP_GLOW = 14;
/** How far the target notch reaches past the arc on each side. */
const NOTCH_OVERHANG = 0.09;

/** How to draw one gauge. */
export interface GaugeStyle {
  center: Point;
  radius: number;
  /** 0 to 1; values outside are clamped. */
  value: number;
  palette: RenderPalette;
  /** Fixed arc color. Leave out to shift from calm to warm to alarm. */
  color?: string;
  /** Where to put the target notch, 0 to 1. */
  target?: number;
  /** Big number in the middle, e.g. "72%". */
  readout?: string;
  /** Small caption under the readout. */
  caption?: string;
}

/** Angle on the dial for a value from 0 to 1. */
export function gaugeAngle(value: number): number {
  return START_ANGLE + SWEEP * clamp01(value);
}

/** Paints a gauge. */
export function drawGauge(ctx: CanvasRenderingContext2D, style: GaugeStyle): void {
  const { center, radius, palette } = style;
  const value = clamp01(style.value);
  const color = style.color ?? levelColor(value, palette);
  const width = radius * THICKNESS;
  const end = gaugeAngle(value);

  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = palette.line;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, START_ANGLE, START_ANGLE + SWEEP);
  ctx.stroke();
  ctx.globalAlpha = 1;

  if (value > 0.002) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(center.x, center.y, radius, START_ANGLE, end);
    ctx.stroke();

    // A lit bead at the tip, so the moving end reads as the live part.
    const tip = { x: center.x + Math.cos(end) * radius, y: center.y + Math.sin(end) * radius };
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = TIP_GLOW;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, width * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  if (style.target !== undefined) drawNotch(ctx, center, radius, width, style.target, palette.ink);
  ctx.lineCap = 'butt';

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (style.readout) {
    ctx.fillStyle = palette.ink;
    ctx.font = `600 ${Math.round(radius * 0.42)}px "Bricolage Grotesque Variable", system-ui, sans-serif`;
    ctx.fillText(style.readout, center.x, center.y - (style.caption ? radius * 0.06 : 0));
  }
  if (style.caption) {
    ctx.fillStyle = palette.mist;
    ctx.font = `500 ${Math.round(radius * 0.17)}px "Figtree Variable", system-ui, sans-serif`;
    ctx.fillText(style.caption, center.x, center.y + radius * 0.36);
  }
  ctx.textBaseline = 'alphabetic';
}

/** A short radial line across the arc marking the target. */
function drawNotch(
  ctx: CanvasRenderingContext2D,
  center: Point,
  radius: number,
  width: number,
  target: number,
  color: string,
): void {
  const angle = gaugeAngle(target);
  const inner = radius - width / 2 - radius * NOTCH_OVERHANG;
  const outer = radius + width / 2 + radius * NOTCH_OVERHANG;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  ctx.moveTo(center.x + Math.cos(angle) * inner, center.y + Math.sin(angle) * inner);
  ctx.lineTo(center.x + Math.cos(angle) * outer, center.y + Math.sin(angle) * outer);
  ctx.stroke();
  ctx.globalAlpha = 1;
}
