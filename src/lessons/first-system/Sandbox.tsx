/**
 * Sandbox for "Your first system": the mini cluster in a lesson frame. The
 * learner changes traffic and takes servers down; the readouts and the
 * metrics sent to the page come from the same snapshots the canvas draws.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import { describeCluster } from '../../render/scenes/describeCluster';
import {
  createVisuals,
  drawScene,
  SCENE_HEIGHT,
  SCENE_WIDTH,
  SERVERS,
  updateVisuals,
} from '../../render/scenes/miniClusterScene';
import { createMiniClusterRun } from '../../render/scenes/miniClusterRun';
import { ServerHotspots } from '../../render/scenes/ServerHotspots';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import { DEFAULT_MINI_CONFIG, MINI_TICK_MS, type MiniSnapshot } from '../../sim/models/miniCluster';
import { Button } from '../../ui/Button';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { FirstSystemMetrics } from './challenges';

/** How often readouts refresh and metrics go to the page. */
const REPORT_INTERVAL_MS = 250;
/** Drops this recent count as "dropping now". */
const RECENT_DROP_MS = 2000;
const TRAFFIC_MIN = 1;
const TRAFFIC_MAX = 14;

/**
 * Keeps the running numbers behind the metrics: when the last drop and the
 * learner's last change happened, and recent drop totals for a sliding count.
 * Mutated only through its methods, from the render loop and event handlers.
 */
interface Tracker {
  /** Notes a new snapshot; returns metrics when it is time to report, else null. */
  observe(snapshot: MiniSnapshot, frameMs: number): FirstSystemMetrics | null;
  /** Restarts the calm clock after the learner changes something. */
  markChange(nowMs: number): void;
  reset(): void;
}

function createTracker(): Tracker {
  let sinceReportMs = 0;
  let lastDropped = 0;
  let lastDropAtMs = 0;
  let lastChangeAtMs = 0;
  /** [sim time, total dropped] samples from the last few seconds. */
  let history: [number, number][] = [];

  return {
    observe(snapshot, frameMs) {
      if (snapshot.dropped > lastDropped) lastDropAtMs = snapshot.timeMs;
      lastDropped = snapshot.dropped;
      sinceReportMs += frameMs;
      if (sinceReportMs < REPORT_INTERVAL_MS) return null;
      sinceReportMs = 0;

      history.push([snapshot.timeMs, snapshot.dropped]);
      while ((history[0]?.[0] ?? Infinity) < snapshot.timeMs - RECENT_DROP_MS) history.shift();
      return {
        traffic: snapshot.traffic,
        serversUp: snapshot.servers.filter((server) => server.up).length,
        serverCount: snapshot.servers.length,
        recentDrops: snapshot.dropped - (history[0]?.[1] ?? snapshot.dropped),
        calmSeconds: (snapshot.timeMs - Math.max(lastDropAtMs, lastChangeAtMs)) / 1000,
      };
    },
    markChange(nowMs) {
      lastChangeAtMs = nowMs;
    },
    reset() {
      sinceReportMs = 0;
      lastDropped = 0;
      lastDropAtMs = 0;
      lastChangeAtMs = 0;
      history = [];
    },
  };
}

/** Numbers shown in the readouts. */
interface Readouts {
  served: number;
  dropped: number;
  dropping: boolean;
}

const NO_READOUTS: Readouts = { served: 0, dropped: 0, dropping: false };

/** The first lesson's sandbox. */
export default function FirstSystemSandbox({ report }: SandboxProps<FirstSystemMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createVisuals(SERVERS.length));
  const [tracker] = useState(createTracker);
  const palette = usePalette();
  const [up, setUp] = useState(() => SERVERS.map(() => true));
  const [traffic, setTraffic] = useState(DEFAULT_MINI_CONFIG.traffic);
  const [readouts, setReadouts] = useState(NO_READOUTS);
  const [run] = useState(() =>
    // Reset puts the cluster back as it started, so the knobs follow it.
    createMiniClusterRun({}, () => {
      tracker.reset();
      setUp(SERVERS.map(() => true));
      setTraffic(DEFAULT_MINI_CONFIG.traffic);
      setReadouts(NO_READOUTS);
    }),
  );

  useSimCanvas(canvasRef, {
    tickMs: MINI_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const frame = run.frames;
      updateVisuals(visuals.current, frame.current, frameMs);
      drawScene({
        ctx,
        width,
        height,
        alpha,
        previous: frame.previous,
        current: frame.current,
        visuals: visuals.current,
        palette: palette(),
        animate: !reduceMotion,
      });
      track(frameMs);
    },
  });

  function nowMs(): number {
    return run.frames.current.timeMs;
  }

  /** Feeds the tracker and, when it reports, updates the readouts and the page. */
  function track(frameMs: number) {
    const snapshot = run.frames.current;
    const metrics = tracker.observe(snapshot, frameMs);
    if (!metrics) return;
    const dropping = metrics.recentDrops > 0;
    setReadouts((old) =>
      old.served === snapshot.served &&
      old.dropped === snapshot.dropped &&
      old.dropping === dropping
        ? old
        : { served: snapshot.served, dropped: snapshot.dropped, dropping },
    );
    report(metrics);
  }

  function markChange() {
    tracker.markChange(nowMs());
  }

  function toggleServer(index: number) {
    const next = up.map((value, i) => (i === index ? !value : value));
    run.cluster.setServerUp(index, next[index] ?? true);
    setUp(next);
    markChange();
  }

  function restoreAll() {
    SERVERS.forEach((_, index) => run.cluster.setServerUp(index, true));
    setUp(SERVERS.map(() => true));
    markChange();
  }

  function changeTraffic(value: number) {
    run.cluster.setTraffic(value);
    setTraffic(value);
    markChange();
  }

  const downCount = up.filter((value) => !value).length;

  return (
    <SandboxFrame
      label="First system sandbox"
      controls={run.controls}
      accent="networking"
      aspect={SCENE_WIDTH / SCENE_HEIGHT}
      narration={describeCluster(up, traffic, readouts.dropping)}
      stage={
        <>
          <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />
          <ServerHotspots
            up={up}
            onToggle={toggleServer}
            onHover={(index) => {
              visuals.current.hovered = index;
            }}
          />
        </>
      }
      panel={
        <div className="grid gap-6">
          <Slider
            label="Traffic"
            value={traffic}
            min={TRAFFIC_MIN}
            max={TRAFFIC_MAX}
            onChange={changeTraffic}
            format={(value) => `${value} requests/s`}
          />
          <div className="grid gap-3">
            <p className="text-sm text-mist">
              {downCount === 0
                ? 'Tap a server in the picture to take it down.'
                : `${downCount} of ${SERVERS.length} servers down. Tap one to bring it back.`}
            </p>
            <Button
              size="sm"
              className="justify-self-start"
              onClick={restoreAll}
              disabled={downCount === 0}
            >
              Bring all servers back
            </Button>
          </div>
        </div>
      }
      readouts={
        <dl className="grid grid-cols-2 gap-3">
          <StatTile label="Served" value={readouts.served} tone="text-storage" />
          <StatTile
            label="Dropped"
            value={readouts.dropped}
            tone={readouts.dropping ? 'text-consensus' : 'text-ink'}
          />
        </dl>
      }
    />
  );
}
