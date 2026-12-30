/**
 * Latency statistics for simulations. Models record how long each request
 * took; lessons ask for percentiles over the last few seconds ("p99 right
 * now"), which is what real dashboards show and what challenges check.
 *
 * Pure and deterministic like the rest of `src/sim/`, so tests can pin exact
 * numbers.
 */
import { clamp } from './math';

/**
 * The `p`th percentile (0 to 100) of `values`, using the nearest-rank method:
 * the smallest value with at least p% of the values at or below it. That is
 * always a real sample, never an average of two, which matches how latency
 * percentiles are usually reported. Returns 0 for no values.
 */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((clamp(p, 0, 100) / 100) * sorted.length);
  return sorted[Math.max(rank, 1) - 1] as number;
}

/** Latencies finished in the last `windowMs` of simulated time. */
export interface LatencyWindow {
  /** Records a request that finished at `atMs` after taking `latencyMs`. */
  add(atMs: number, latencyMs: number): void;
  /** The `p`th percentile of samples newer than `nowMs - windowMs`; 0 when there are none. */
  percentile(nowMs: number, p: number): number;
  /** How many samples fall inside the window at `nowMs`. */
  count(nowMs: number): number;
  clear(): void;
}

/** Creates an empty sliding window of latencies. */
export function createLatencyWindow(windowMs: number): LatencyWindow {
  if (!(windowMs > 0)) throw new RangeError(`windowMs must be positive, got ${windowMs}`);
  // Samples arrive in time order, so old ones are always at the front.
  let samples: { atMs: number; latencyMs: number }[] = [];

  function prune(nowMs: number): void {
    const cutoff = nowMs - windowMs;
    let first = 0;
    while (first < samples.length && (samples[first]?.atMs ?? Infinity) <= cutoff) first += 1;
    if (first > 0) samples = samples.slice(first);
  }

  return {
    add(atMs, latencyMs) {
      samples.push({ atMs, latencyMs });
    },
    percentile(nowMs, p) {
      prune(nowMs);
      return percentile(
        samples.map((sample) => sample.latencyMs),
        p,
      );
    },
    count(nowMs) {
      prune(nowMs);
      return samples.length;
    },
    clear() {
      samples = [];
    },
  };
}
