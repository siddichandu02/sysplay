/**
 * Kit page demo of the render layer's readouts: a gauge for how full the
 * server queues are and a live chart of requests served and dropped per
 * second, both fed by a real mini cluster on the sim engine. Traffic and the
 * time controls change what they show, so a change to the gauge or chart can
 * be checked here in both themes before it reaches a lesson.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import { drawChart } from '../../render/chart';
import { drawGauge } from '../../render/gauge';
import { easeToward } from '../../render/geometry';
import { createRateSampler, type RateSampler } from '../../render/rateSampler';
import { createSeries, niceCeiling, type Series } from '../../render/series';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas, type CanvasFrame } from '../../render/useSimCanvas';
import {
  createMiniCluster,
  MINI_TICK_MS,
  type MiniCluster,
  type MiniSnapshot,
} from '../../sim/models/miniCluster';
import { createTimeControls, type TimeControls } from '../../sim/timeControls';
import { Slider } from '../../ui/Slider';
import { TimeControlCluster } from '../../ui/TimeControlCluster';

/** Ticks per chart sample: two samples a second at 20 ticks per second. */
const SAMPLE_TICKS = 10;
/** Each rate is measured over the last two seconds, so random arrivals don't jitter the line. */
const RATE_WINDOW_TICKS = 40;
/** Samples on screen: 24 seconds of history. */
const CHART_SAMPLES = 48;
const START_TRAFFIC = 8;
const TRAFFIC_MIN = 1;
const TRAFFIC_MAX = 14;
/** Queue fill the gauge marks as the line not to cross. */
const GAUGE_TARGET = 0.75;
/** Easing for the gauge sweep and the chart's rescale, in ms. */
const GAUGE_EASE_MS = 320;
const SCALE_EASE_MS = 600;
/** Below this canvas width the gauge sits above the chart. */
const STACK_BELOW_PX = 480;
/** How often the screen reader summary refreshes. */
const SUMMARY_INTERVAL_MS = 2000;

/** The sim, its controls and the readouts' data, owned outside React. */
interface ReadoutRun {
  cluster: MiniCluster;
  controls: TimeControls;
  latest: MiniSnapshot;
  served: Series;
  dropped: Series;
  samplers: RateSampler[];
  /** Eased display values. */
  gauge: number;
  top: number;
  advance(): void;
  /** Eases the gauge and the chart's scale toward the latest numbers. */
  ease(frameMs: number): void;
}

function createReadoutRun(): ReadoutRun {
  const cluster = createMiniCluster({ traffic: START_TRAFFIC });
  const served = createSeries(CHART_SAMPLES);
  const dropped = createSeries(CHART_SAMPLES);
  const sampler = (series: Series) =>
    createRateSampler({
      series,
      tickMs: MINI_TICK_MS,
      everyTicks: SAMPLE_TICKS,
      windowTicks: RATE_WINDOW_TICKS,
    });
  const [servedSampler, droppedSampler] = [sampler(served), sampler(dropped)];

  const run: ReadoutRun = {
    cluster,
    latest: cluster.snapshot(),
    served,
    dropped,
    samplers: [servedSampler, droppedSampler],
    gauge: 0,
    top: niceCeiling(START_TRAFFIC),
    advance() {
      cluster.tick();
      run.latest = cluster.snapshot();
      servedSampler.tick(run.latest.served);
      droppedSampler.tick(run.latest.dropped);
    },
    ease(frameMs) {
      run.gauge = easeToward(run.gauge, queueFill(run.latest), frameMs, GAUGE_EASE_MS);
      const peak = Math.max(served.max(), dropped.max(), 1);
      run.top = easeToward(run.top, niceCeiling(peak * 1.1), frameMs, SCALE_EASE_MS);
    },
    controls: createTimeControls({
      step: () => run.advance(),
      reset: () => {
        cluster.sim.reset();
        run.latest = cluster.snapshot();
        run.samplers.forEach((each) => each.reset());
      },
    }),
  };
  // Run a chart's worth of history up front, so the page opens on a full chart.
  for (let tick = 0; tick < CHART_SAMPLES * SAMPLE_TICKS; tick += 1) run.advance();
  run.gauge = queueFill(run.latest);
  return run;
}

/** Average queue fill of the servers that are up, 0 to 1. */
function queueFill(snapshot: MiniSnapshot): number {
  const up = snapshot.servers.filter((server) => server.up);
  if (up.length === 0) return 0;
  return up.reduce((sum, server) => sum + server.load, 0) / up.length;
}

/** Live gauge and chart, with traffic and time controls. */
export function LiveReadouts() {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [run] = useState(createReadoutRun);
  const palette = usePalette();
  const [traffic, setTraffic] = useState(START_TRAFFIC);
  const [summary, setSummary] = useState('');
  const summaryClock = useRef(0);

  useSimCanvas(canvasRef, {
    tickMs: MINI_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: (frame) => {
      drawReadouts(frame);
      summaryClock.current += frame.frameMs;
      if (summaryClock.current >= SUMMARY_INTERVAL_MS) {
        summaryClock.current = 0;
        setSummary(describe());
      }
    },
  });

  function drawReadouts({ ctx, width, height, alpha, frameMs }: CanvasFrame) {
    const colors = palette();
    run.ease(frameMs);

    const stacked = width < STACK_BELOW_PX;
    const radius = stacked ? Math.min(width * 0.22, 64) : Math.min(height * 0.36, 76);
    const center = stacked
      ? { x: width / 2, y: radius + 12 }
      : { x: radius + 16, y: height / 2 + radius * 0.08 };
    const chartLeft = stacked ? 0 : center.x + radius + 40;
    const chartTop = stacked ? center.y + radius + 28 : 16;

    drawGauge(ctx, {
      center,
      radius,
      value: run.gauge,
      palette: colors,
      target: GAUGE_TARGET,
      readout: `${Math.round(run.gauge * 100)}%`,
      caption: 'queues full',
    });
    drawChart(ctx, {
      rect: { x: chartLeft, y: chartTop, width: width - chartLeft, height: height - chartTop - 4 },
      lines: [
        { series: run.served, color: colors.served },
        { series: run.dropped, color: colors.dropped, fill: false },
      ],
      top: run.top,
      // Reduced motion: hold still and move a whole sample at a time.
      scroll: reduceMotion ? 1 : (run.samplers[0]?.scroll(alpha) ?? 0),
      palette: colors,
      format: (value) => `${Math.round(value)} per second`,
    });
  }

  function describe(): string {
    const served = Math.round(run.served.latest() ?? 0);
    const dropped = Math.round(run.dropped.latest() ?? 0);
    const fill = Math.round(queueFill(run.latest) * 100);
    return `Serving about ${served} requests a second, dropping ${dropped}. Queues are ${fill}% full.`;
  }

  function changeTraffic(value: number) {
    run.cluster.setTraffic(value);
    setTraffic(value);
  }

  return (
    <div className="grid gap-6">
      <canvas
        ref={canvasRef}
        className="h-[340px] w-full sm:h-[200px]"
        aria-hidden="true"
        data-testid="readouts-canvas"
      />
      <p className="sr-only" aria-live="polite">
        {summary}
      </p>
      <div className="grid items-center gap-5 sm:grid-cols-[auto_1fr] sm:gap-8">
        <TimeControlCluster
          controls={run.controls}
          label="Readout time"
          className="justify-self-start"
        />
        <Slider
          label="Incoming traffic"
          value={traffic}
          min={TRAFFIC_MIN}
          max={TRAFFIC_MAX}
          onChange={changeTraffic}
          format={(value) => `${value} requests/s`}
        />
      </div>
      <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-mist">
        <Legend color="var(--sp-storage)" label="Served per second" />
        <Legend color="var(--sp-consensus)" label="Dropped per second" />
      </ul>
    </div>
  );
}

/** One legend entry: a short line swatch and its name. */
function Legend({ color, label }: { color: string; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ background: color }} />
      {label}
    </li>
  );
}
