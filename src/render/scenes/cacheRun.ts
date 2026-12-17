/**
 * The cache ready to draw: a {@link SimRun} plus the rolling hit rate series
 * behind its chart strip, sampled on the shared chart clock and cleared on
 * reset.
 */
import {
  CACHE_TICK_MS,
  createCache,
  type Cache,
  type CacheConfig,
  type CacheSnapshot,
} from '../../sim/models/cache';
import { isChartSampleTick } from '../chartClock';
import { createSeries, type Series } from '../series';
import { createSimRun, type SimRun } from '../simRun';

/** Samples kept on the chart: the last 15 seconds. */
const CHART_SAMPLES = 60;

/** A running cache with its hit rate history. */
export interface CacheRun extends SimRun<Cache, CacheSnapshot> {
  /** Hit rate as a percentage, one sample per chart clock tick. */
  readonly hitRate: Series;
}

/** Creates a cache run. `onReset` runs after the sim, frames and chart are cleared. */
export function createCacheRun(config: Partial<CacheConfig> = {}, onReset?: () => void): CacheRun {
  const hitRate = createSeries(CHART_SAMPLES);
  const run = createSimRun<Cache, CacheSnapshot>(createCache(config), {
    onTick(snapshot) {
      if (isChartSampleTick(snapshot.timeMs, CACHE_TICK_MS)) hitRate.push(snapshot.hitRate * 100);
    },
    onReset() {
      hitRate.clear();
      onReset?.();
    },
  });
  return Object.assign(run, { hitRate });
}
