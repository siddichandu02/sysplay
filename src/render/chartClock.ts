/**
 * The rhythm live strip charts sample at. Scenes push a sample every few sim
 * ticks (not every frame), so pausing, stepping and fast-forwarding all chart
 * correctly; between samples the chart scrolls by how far the sim has got
 * toward the next one. Shared so every scene's chart moves the same way.
 */

/** Ticks between chart samples: four samples per simulated second at 50 ms ticks. */
export const CHART_SAMPLE_TICKS = 5;

/** Whole ticks elapsed at `timeMs`. Rounded, since sim time is a multiple of the tick. */
function ticksAt(timeMs: number, tickMs: number): number {
  return Math.round(timeMs / tickMs);
}

/** True on ticks where a chart should take a sample. */
export function isChartSampleTick(timeMs: number, tickMs: number): boolean {
  return ticksAt(timeMs, tickMs) % CHART_SAMPLE_TICKS === 0;
}

/**
 * How far the chart has scrolled toward its next sample, 0 to 1, given the
 * current snapshot's time and the render loop's blend between ticks.
 */
export function chartScroll(timeMs: number, tickMs: number, alpha: number): number {
  return ((ticksAt(timeMs, tickMs) % CHART_SAMPLE_TICKS) + alpha) / CHART_SAMPLE_TICKS;
}
