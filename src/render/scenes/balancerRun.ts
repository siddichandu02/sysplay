/**
 * The load balancer ready to draw: a {@link SimRun} plus the rolling p99
 * series behind its latency strip. The series is sampled on the shared chart
 * clock (sim ticks, not frames), and a reset clears it along with the sim.
 */
import {
  createLoadBalancer,
  LB_TICK_MS,
  type LbSnapshot,
  type LoadBalancer,
  type LoadBalancerConfig,
} from '../../sim/models/loadBalancer';
import { isChartSampleTick } from '../chartClock';
import { createSeries, type Series } from '../series';
import { createSimRun, type SimRun } from '../simRun';

/** Samples kept on the chart: the last 15 seconds. */
const CHART_SAMPLES = 60;

/** A running load balancer with its latency history. */
export interface BalancerRun extends SimRun<LoadBalancer, LbSnapshot> {
  /** p99 latency in ms, one sample per chart clock tick. */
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
      if (isChartSampleTick(snapshot.timeMs, LB_TICK_MS)) p99.push(snapshot.p99Ms);
    },
    onReset() {
      p99.clear();
      onReset?.();
    },
  });
  return Object.assign(run, { p99 });
}
