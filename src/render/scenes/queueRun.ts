/**
 * The work queue ready to draw: a {@link SimRun} plus the rolling history of
 * the line's length behind its chart strip, sampled on the shared chart
 * clock and cleared on reset.
 */
import {
  createWorkQueue,
  QUEUE_TICK_MS,
  type QueueConfig,
  type QueueSnapshot,
  type WorkQueue,
} from '../../sim/models/workQueue';
import { isChartSampleTick } from '../chartClock';
import { createSeries, type Series } from '../series';
import { createSimRun, type SimRun } from '../simRun';

/** Samples kept on the chart: the last 15 seconds. */
const CHART_SAMPLES = 60;

/** A running work queue with the history of its line. */
export interface QueueRun extends SimRun<WorkQueue, QueueSnapshot> {
  /** Messages in line, one sample per chart clock tick. */
  readonly waiting: Series;
}

/** Creates a queue run. `onReset` runs after the sim, frames and chart are cleared. */
export function createQueueRun(config: Partial<QueueConfig> = {}, onReset?: () => void): QueueRun {
  const waiting = createSeries(CHART_SAMPLES);
  const run = createSimRun<WorkQueue, QueueSnapshot>(createWorkQueue(config), {
    onTick(snapshot) {
      if (isChartSampleTick(snapshot.timeMs, QUEUE_TICK_MS)) waiting.push(snapshot.waiting);
    },
    onReset() {
      waiting.clear();
      onReset?.();
    },
  });
  return Object.assign(run, { waiting });
}
