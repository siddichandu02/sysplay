/**
 * Live chart: one or more rolling series drawn as smooth lines with a soft
 * fill, scrolling left as time passes. A glowing bead rides the right edge,
 * marking "now".
 *
 * To scroll smoothly between samples, every point sits one slot to the right
 * of where it would be at rest and slides left as `scroll` goes from 0 to 1.
 * The newest segment is clipped at the right edge, so the bead glides from the
 * previous sample's value to the newest one and arrives exactly as the next
 * sample is pushed: no jumps, at the cost of showing data one sample late.
 */
import type { Point } from './geometry';
import type { RenderPalette } from './palette';
import type { Series } from './series';
import { canvasFont } from './fonts';

/** Bisection steps when finding the bead on a curve; plenty for sub-pixel accuracy. */
const SOLVE_STEPS = 14;
const LINE_WIDTH = 2;
const BEAD_RADIUS = 3.2;
const BEAD_GLOW = 12;
/** Opacity of the area fill just under the line; it fades to nothing at the base. */
const FILL_OPACITY = 0.22;
const LABEL_FONT = canvasFont(500, 11);

/** The plot area, in the context's current units. */
export interface ChartRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One line on the chart. */
export interface ChartLine {
  series: Series;
  color: string;
  /** Soft area fill under the line. Default true; turn off for overlapping lines. */
  fill?: boolean;
}

/** How to draw one chart. */
export interface ChartStyle {
  rect: ChartRect;
  lines: readonly ChartLine[];
  /** Value at the top edge. Ease it toward `niceCeiling(max)` so rescaling glides. */
  top: number;
  /** Progress toward the next sample, 0 to 1. */
  scroll: number;
  palette: RenderPalette;
  /** A dashed line to stay under, e.g. a latency budget. */
  threshold?: { value: number; label: string };
  /** Formats the top-of-axis label. */
  format?: (value: number) => string;
}

/** Where sample `index` of `count` sits on screen. Exported for tests. */
export function samplePoint(
  rect: ChartRect,
  capacity: number,
  count: number,
  index: number,
  value: number,
  top: number,
  scroll: number,
): Point {
  const step = rect.width / (capacity - 1);
  const age = count - 1 - index;
  return {
    // One slot right of rest, sliding left as scroll grows (see the header).
    x: rect.x + rect.width - (age - 1 + scroll) * step,
    y: rect.y + rect.height - (Math.max(0, value) / top) * rect.height,
  };
}

/**
 * Point on the smooth segment from `from` to `to` (horizontal tangents at
 * both ends, so it never overshoots) at a given x. Exported for tests.
 */
export function segmentAtX(from: Point, to: Point, x: number): Point {
  const span = to.x - from.x;
  if (span <= 0) return to;
  const target = (x - from.x) / span;
  // x(t) for control points at 0, 1/2, 1/2, 1 of the span: monotone, so bisect.
  const xAt = (t: number) => 1.5 * t * (1 - t) + t ** 3;
  let low = 0;
  let high = 1;
  for (let step = 0; step < SOLVE_STEPS; step += 1) {
    const middle = (low + high) / 2;
    if (xAt(middle) < target) low = middle;
    else high = middle;
  }
  const t = (low + high) / 2;
  const rise = 3 * (1 - t) * t * t + t ** 3;
  return { x, y: from.y + (to.y - from.y) * rise };
}

/** Paints a live chart. */
export function drawChart(ctx: CanvasRenderingContext2D, style: ChartStyle): void {
  const { rect, palette, top } = style;

  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rect.x, rect.y + rect.height + 0.5);
  ctx.lineTo(rect.x + rect.width, rect.y + rect.height + 0.5);
  ctx.stroke();

  for (const line of style.lines) drawLine(ctx, style, line);

  if (style.threshold) drawThreshold(ctx, style, style.threshold);

  ctx.font = LABEL_FONT;
  ctx.fillStyle = palette.mist;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText((style.format ?? String)(top), rect.x, rect.y);
  ctx.textBaseline = 'alphabetic';
}

function drawLine(ctx: CanvasRenderingContext2D, style: ChartStyle, line: ChartLine): void {
  const { rect, top, scroll } = style;
  const { values, capacity } = line.series;
  if (values.length < 2) return;

  const points = values.map((value, index) =>
    samplePoint(rect, capacity, values.length, index, value, top, scroll),
  );
  const right = rect.x + rect.width;
  const last = points[points.length - 1] as Point;
  const beforeLast = points[points.length - 2] as Point;
  const head = segmentAtX(beforeLast, last, right);

  const trace = () => {
    const first = points[0] as Point;
    ctx.moveTo(first.x, first.y);
    for (let index = 1; index < points.length; index += 1) {
      const from = points[index - 1] as Point;
      const to = points[index] as Point;
      const middle = (from.x + to.x) / 2;
      ctx.bezierCurveTo(middle, from.y, middle, to.y, to.x, to.y);
    }
  };

  // Clip at the right edge so the newest segment grows in from "now".
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y - BEAD_RADIUS * 2, rect.width, rect.height + BEAD_RADIUS * 4);
  ctx.clip();

  if (line.fill !== false) {
    const gradient = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.height);
    gradient.addColorStop(0, line.color);
    gradient.addColorStop(1, 'transparent');
    ctx.globalAlpha = FILL_OPACITY;
    ctx.fillStyle = gradient;
    ctx.beginPath();
    trace();
    ctx.lineTo(last.x, rect.y + rect.height);
    ctx.lineTo((points[0] as Point).x, rect.y + rect.height);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.strokeStyle = line.color;
  ctx.lineWidth = LINE_WIDTH;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  trace();
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = line.color;
  ctx.shadowColor = line.color;
  ctx.shadowBlur = BEAD_GLOW;
  ctx.beginPath();
  ctx.arc(head.x, head.y, BEAD_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

function drawThreshold(
  ctx: CanvasRenderingContext2D,
  { rect, top, palette }: ChartStyle,
  threshold: { value: number; label: string },
): void {
  if (threshold.value > top) return;
  const y = rect.y + rect.height - (threshold.value / top) * rect.height;
  ctx.strokeStyle = palette.dropped;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 5]);
  ctx.beginPath();
  ctx.moveTo(rect.x, y);
  ctx.lineTo(rect.x + rect.width, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = LABEL_FONT;
  ctx.fillStyle = palette.dropped;
  ctx.textAlign = 'right';
  ctx.fillText(threshold.label, rect.x + rect.width, y - 5);
  ctx.globalAlpha = 1;
}
