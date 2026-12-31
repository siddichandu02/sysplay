/**
 * The row of "what the marks mean" along the bottom of a lesson scene.
 *
 * Every scene draws its own marks (a dot, a card, a ballot), but the row
 * itself is the same everywhere: a mark, a word, a gap, the next mark.
 * Placing items at hand-picked x positions broke as soon as text grew (see
 * readableFont), so the row is laid out from measured text instead: items
 * sit an even gap apart and the whole row is centered between the scene's
 * margins.
 */
import { clamp } from '../sim/math';
import { readableFont } from './text';

/** Space between a mark and its word, in design pixels. */
export const LEGEND_MARK_GAP = 5;
/** The widest gap between two items; shorter rows stay together and center. */
export const LEGEND_MAX_GAP = 18;
/** The narrowest gap between two items before the row runs past its margins. */
const LEGEND_MIN_GAP = 6;
/** Puts the baseline of the words on the marks' center line. */
const LEGEND_BASELINE = 3.3;

/** One entry in a legend row. */
export interface LegendItem {
  /** The word next to the mark. */
  text: string;
  /** How wide the mark is, in design pixels. */
  markWidth: number;
  /** Draws the mark centered on `(x, y)`, setting whatever style it needs. */
  paintMark: (x: number, y: number) => void;
}

/** Where a legend row goes and how its words look. */
export interface LegendStyle {
  /** Left and right margins the row must stay inside. */
  left: number;
  right: number;
  /** Center line of the marks. */
  y: number;
  /** Font for the words, in design pixels; grown on small screens. */
  font: string;
  /** Color of the words. */
  color: string;
}

/**
 * Left edges for items of the given widths: an even gap between them, at
 * most LEGEND_MAX_GAP, with the row centered between `left` and `right`.
 * If even the smallest gap doesn't fit, the row starts at `left`.
 */
export function layoutLegendRow(widths: readonly number[], left: number, right: number): number[] {
  if (widths.length === 0) return [];
  const total = widths.reduce((sum, width) => sum + width, 0);
  const span = right - left;
  const gaps = widths.length - 1;
  const gap = gaps === 0 ? 0 : clamp((span - total) / gaps, LEGEND_MIN_GAP, LEGEND_MAX_GAP);
  const rowWidth = total + gap * gaps;
  let x = left + Math.max(0, (span - rowWidth) / 2);
  return widths.map((width) => {
    const at = x;
    x += width + gap;
    return at;
  });
}

/** Draws a legend row: each item's mark, then its word, spaced by measured width. */
export function drawLegendRow(
  ctx: CanvasRenderingContext2D,
  items: readonly LegendItem[],
  { left, right, y, font, color }: LegendStyle,
): void {
  ctx.font = readableFont(ctx, font);
  const widths = items.map(
    ({ text, markWidth }) => markWidth + LEGEND_MARK_GAP + ctx.measureText(text).width,
  );
  const starts = layoutLegendRow(widths, left, right);
  items.forEach(({ text, markWidth, paintMark }, index) => {
    const x = starts[index] ?? left;
    ctx.save();
    paintMark(x + markWidth / 2, y);
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.font = readableFont(ctx, font);
    ctx.textAlign = 'left';
    ctx.fillStyle = color;
    ctx.fillText(text, x + markWidth + LEGEND_MARK_GAP, y + LEGEND_BASELINE);
  });
}
