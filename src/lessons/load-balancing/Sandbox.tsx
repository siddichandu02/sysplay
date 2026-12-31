/**
 * Sandbox for the load balancing lesson. The learner picks a strategy,
 * turns traffic up, and slows or kills servers; the canvas shows requests
 * flowing and the p99 strip, and the panel shows where each request went.
 * Readouts, narration and challenge metrics all come from the tracker, which
 * reads the same snapshots the canvas draws.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import { chartScroll } from '../../render/chartClock';
import { createBalancerRun } from '../../render/scenes/balancerRun';
import {
  BALANCER_SCENE_HEIGHT,
  BALANCER_SCENE_WIDTH,
  BALANCER_SERVER_NAMES,
  BALANCER_SERVERS,
  BIG_SERVER,
  createBalancerVisuals,
  drawBalancerScene,
  formatLatency,
  updateBalancerVisuals,
} from '../../render/scenes/balancerScene';
import { ServerHotspots } from '../../render/scenes/ServerHotspots';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import { DEFAULT_LB_CONFIG, LB_TICK_MS, type Strategy } from '../../sim/models/loadBalancer';
import { clamp } from '../../sim/math';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import { P99_TARGET_MS, type LoadBalancingMetrics } from './challenges';
import { describeBalancer } from './narration';
import { ServerList, type ServerControlState } from './ServerList';
import { createBalancerTracker, type BalancerReport } from './tracker';

const TRAFFIC_MIN = 2;
const TRAFFIC_MAX = 16;
const BIG_SPEED = DEFAULT_LB_CONFIG.speeds[BIG_SERVER] ?? 1;

const STRATEGY_CHOICES: readonly Choice<Strategy>[] = [
  {
    value: 'round-robin',
    label: 'Round robin',
    description: 'Takes turns. Ignores how busy anyone is.',
  },
  {
    value: 'least-connections',
    label: 'Least connections',
    description: 'Picks the server with the fewest unfinished requests.',
  },
  {
    value: 'weighted',
    label: 'Weighted round robin',
    description: `Takes turns by size: the big server gets ${BIG_SPEED} for every 1.`,
  },
];

const healthyServers = (): ServerControlState[] =>
  BALANCER_SERVERS.map(() => ({ up: true, slow: false }));

/** What the readouts show, refreshed with each report. */
interface Readouts {
  p50Ms: number;
  p99Ms: number;
  dropped: number;
  dropping: boolean;
  shares: number[];
  metrics: LoadBalancingMetrics | null;
}

const NO_READOUTS: Readouts = {
  p50Ms: 0,
  p99Ms: 0,
  dropped: 0,
  dropping: false,
  shares: BALANCER_SERVERS.map(() => 0),
  metrics: null,
};

/** The load balancing lesson's sandbox. */
export default function LoadBalancingSandbox({ report }: SandboxProps<LoadBalancingMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createBalancerVisuals(BALANCER_SERVERS.length, P99_TARGET_MS));
  const [tracker] = useState(createBalancerTracker);
  const palette = usePalette();
  const [strategy, setStrategy] = useState(DEFAULT_LB_CONFIG.strategy);
  const [traffic, setTraffic] = useState(DEFAULT_LB_CONFIG.traffic);
  const [servers, setServers] = useState(healthyServers);
  const [readouts, setReadouts] = useState(NO_READOUTS);
  const [run] = useState(() =>
    // Reset puts the system back as it started, so the knobs follow it.
    createBalancerRun({}, () => {
      tracker.reset();
      setStrategy(DEFAULT_LB_CONFIG.strategy);
      setTraffic(DEFAULT_LB_CONFIG.traffic);
      setServers(healthyServers());
      setReadouts(NO_READOUTS);
    }),
  );

  useSimCanvas(canvasRef, {
    tickMs: LB_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateBalancerVisuals(visuals.current, current, run.p99, P99_TARGET_MS, frameMs);
      drawBalancerScene({
        ctx,
        width,
        height,
        alpha,
        previous,
        current,
        visuals: visuals.current,
        palette: palette(),
        p99: run.p99,
        scroll: chartScroll(current.timeMs, LB_TICK_MS, alpha),
        targetMs: P99_TARGET_MS,
        animate: !reduceMotion,
      });
      const next = tracker.observe(current, frameMs);
      if (next) publish(next);
    },
  });

  /** Updates the readouts and sends the metrics to the page. */
  function publish(next: BalancerReport) {
    setReadouts({
      p50Ms: next.p50Ms,
      p99Ms: next.metrics.p99Ms,
      dropped: next.dropped,
      dropping: next.dropping,
      shares: next.shares,
      metrics: next.metrics,
    });
    report(next.metrics);
  }

  function markChange() {
    tracker.markChange(run.frames.current.timeMs);
  }

  function changeStrategy(value: Strategy) {
    run.model.setStrategy(value);
    setStrategy(value);
    markChange();
  }

  function changeTraffic(value: number) {
    const clamped = clamp(value, TRAFFIC_MIN, TRAFFIC_MAX);
    run.model.setTraffic(clamped);
    setTraffic(clamped);
    markChange();
  }

  function updateServer(index: number, change: Partial<ServerControlState>) {
    const current = servers[index];
    if (!current) return;
    const next = { ...current, ...change };
    if (next.up !== current.up) run.model.setServerUp(index, next.up);
    if (next.slow !== current.slow) run.model.setServerSlow(index, next.slow);
    setServers(servers.map((server, i) => (i === index ? next : server)));
    markChange();
  }

  const over = readouts.p99Ms > P99_TARGET_MS;
  const narration = readouts.metrics
    ? describeBalancer(readouts.metrics, readouts.dropping)
    : `${STRATEGY_CHOICES[0]?.label} is spreading ${traffic} requests per second over ${servers.length} servers.`;

  return (
    <SandboxFrame
      label="Load balancer sandbox"
      controls={run.controls}
      accent="networking"
      aspect={BALANCER_SCENE_WIDTH / BALANCER_SCENE_HEIGHT}
      narration={narration}
      stage={
        <>
          <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />
          <ServerHotspots
            up={servers.map((server) => server.up)}
            points={BALANCER_SERVERS}
            scene={{ width: BALANCER_SCENE_WIDTH, height: BALANCER_SCENE_HEIGHT }}
            names={BALANCER_SERVER_NAMES}
            onToggle={(index) => updateServer(index, { up: !(servers[index]?.up ?? true) })}
            onHover={(index) => {
              visuals.current.hovered = index;
            }}
          />
        </>
      }
      panel={
        <div className="grid gap-6">
          <ChoiceGroup
            label="Strategy"
            choices={STRATEGY_CHOICES}
            value={strategy}
            onChange={changeStrategy}
            accent="messaging"
          />
          <div className="grid gap-3">
            <Slider
              label="Traffic"
              value={traffic}
              min={TRAFFIC_MIN}
              max={TRAFFIC_MAX}
              onChange={changeTraffic}
              format={(value) => `${value} requests/s`}
            />
            <Button
              size="sm"
              className="justify-self-start"
              onClick={() => changeTraffic(traffic * 2)}
              disabled={traffic >= TRAFFIC_MAX}
            >
              Double the traffic
            </Button>
          </div>
          <ServerList
            servers={servers}
            shares={readouts.shares}
            bigSpeed={BIG_SPEED}
            onToggleUp={(index) => updateServer(index, { up: !(servers[index]?.up ?? true) })}
            onToggleSlow={(index) =>
              updateServer(index, { slow: !(servers[index]?.slow ?? false) })
            }
          />
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="p99"
            value={readouts.p99Ms}
            format={formatLatency}
            tone={over ? 'text-consensus' : 'text-storage'}
          />
          <StatTile size="sm" label="p50" value={readouts.p50Ms} format={formatLatency} />
          <StatTile
            size="sm"
            label="Dropped"
            value={readouts.dropped}
            tone={readouts.dropping ? 'text-consensus' : 'text-ink'}
          />
        </dl>
      }
    />
  );
}
