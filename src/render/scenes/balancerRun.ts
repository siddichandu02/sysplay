/**
 * The load balancer ready to draw: a {@link SimRun} plus the rolling p99
 * series behind its latency strip. The series is sampled from sim ticks (not
 * frames), so pausing, stepping and speeding up all chart correctly, and a
 * reset clears it along with the sim.
 */
import {
  createLoadBalancer,
  LB_TICK_MS,
  type LbSnapshot,
  type LoadBalancer,
  type LoadBalancerConfig,
} from '../../sim/models/loadBalancer';
import { createSeries, type Series } from '../series';
import { createSimRun, type SimRun } from '../simRun';

/** Ticks between chart samples: four samples per simulated second. */
export const CHART_SAMPLE_TICKS = 5;
/** Samples kept on the chart: the last 15 seconds. */
const CHART_SAMPLES = 60;

/** A running load balancer with its latency history. */
export interface BalancerRun extends SimRun<LoadBalancer, LbSnapshot> {
  /** p99 latency in ms, one sample every {@link CHART_SAMPLE_TICKS} ticks. */
  readonly p99: Series;
}

/** Creates a load balancer run. `onReset` runs after the sim, frames and chart are cleared. */
export function createBalancerRun(
  config: Partial<LoadBalancerConfig> = {},
  onReset?: () => void,
): BalancerRun {
  const p99 = createSeries(CHART_SAMPLES);
  const run = createSimRun<LoadBalancer, LbSnapshot>(createLoadBalancer(config), {
    onTick(snapshot) {
      if (Math.round(snapshot.timeMs / LB_TICK_MS) % CHART_SAMPLE_TICKS === 0) {
        p99.push(snapshot.p99Ms);
      }
    },
    onReset() {
      p99.clear();
      onReset?.();
    },
  });
  return Object.assign(run, { p99 });
}

/**
 * How far the chart has scrolled toward its next sample, 0 to 1, given the
 * current snapshot and the render loop's blend between ticks.
 */
export function chartScroll(snapshot: LbSnapshot, alpha: number): number {
  const tick = Math.round(snapshot.timeMs / LB_TICK_MS);
  return ((tick % CHART_SAMPLE_TICKS) + alpha) / CHART_SAMPLE_TICKS;
}
