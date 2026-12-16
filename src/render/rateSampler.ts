/**
 * Turns a running total (requests served so far, drops so far) into a rate
 * per second, sampled every few sim ticks into a {@link Series}. It also says
 * how far we are toward the next sample, which is the `scroll` a live chart
 * needs to slide smoothly. Driven by sim ticks, so pausing or speeding up the
 * sim pauses or speeds up the chart with it.
 *
 * Arrivals are random, so a rate measured over half a second jitters a lot.
 * Each sample is measured over a longer trailing window (`windowTicks`), which
 * keeps the line calm without slowing how often it updates.
 */
import type { Series } from './series';

/** Options for {@link createRateSampler}. */
export interface RateSamplerOptions {
  series: Series;
  /** Simulated milliseconds per tick. */
  tickMs: number;
  /** Ticks between samples. */
  everyTicks: number;
  /** Ticks each rate is measured over. Defaults to `everyTicks`. */
  windowTicks?: number;
}

/** Feeds a series with per-second rates from a cumulative counter. */
export interface RateSampler {
  /** Call once per sim tick with the counter's current total. */
  tick(total: number): void;
  /** Progress toward the next sample for a frame `alpha` of a tick past the last one. */
  scroll(alpha: number): number;
  /** Starts over from a total (usually 0, after a sim reset). Clears the series. */
  reset(total?: number): void;
}

/** Creates a rate sampler. */
export function createRateSampler(options: RateSamplerOptions): RateSampler {
  const { series, tickMs, everyTicks } = options;
  const windowTicks = Math.max(1, options.windowTicks ?? everyTicks);
  let ticks = 0;
  // Totals at the end of recent ticks, oldest first; at most windowTicks + 1.
  let history: number[] = [];

  return {
    tick(total) {
      if (history.length === 0) history.push(total);
      history.push(total);
      if (history.length > windowTicks + 1) history.shift();
      ticks += 1;
      if (ticks < everyTicks) return;
      ticks = 0;
      const span = history.length - 1;
      const oldest = history[0] ?? total;
      series.push((total - oldest) / ((span * tickMs) / 1000));
    },
    scroll: (alpha) => Math.min(1, (ticks + alpha) / everyTicks),
    reset(total = 0) {
      ticks = 0;
      history = [total];
      series.clear();
    },
  };
}
