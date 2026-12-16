/**
 * The live system on the home page. A mini cluster runs in a canvas; the
 * visitor can take servers down (click or keyboard), change the traffic, and
 * watch the load balancer route around the gap. Each server has an invisible
 * button over it, so everything works with a keyboard and a screen reader
 * hears what changed. A small time-control pill pauses, steps or speeds up
 * the run, so the visitor can freeze a moment and look at it.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createMiniCluster,
  DEFAULT_MINI_CONFIG,
  MINI_TICK_MS,
  type MiniCluster,
  type MiniSnapshot,
} from '../../sim/models/miniCluster';
import { Button } from '../../ui/Button';
import { describeCluster } from './describeCluster';
import { motionFor } from '../../ui/motion';
import { createTimeControls, type TimeControls } from '../../sim/timeControls';
import { Slider } from '../../ui/Slider';
import { TimeControlCluster } from '../../ui/TimeControlCluster';
import { useTimeState } from '../../render/useTimeControls';
import { subscribeTheme } from '../../ui/theme';
import {
  createVisuals,
  drawScene,
  readPalette,
  SCENE_HEIGHT,
  SCENE_WIDTH,
  SERVERS,
  updateVisuals,
  type ScenePalette,
} from './heroScene';

/** How often the numbers under the canvas refresh. Faster just flickers. */
const STATS_INTERVAL_MS = 250;
/** A server counts as "dropping" if it dropped anything this recently. */
const RECENT_DROP_MS = 1500;
const TRAFFIC_MIN = 1;
const TRAFFIC_MAX = 14;

/** Numbers shown under the canvas. */
interface HeroStats {
  served: number;
  dropped: number;
  /** True while requests are being lost. */
  dropping: boolean;
}

/** The cluster, its time controls, and the two latest snapshots to draw between. */
interface HeroRun {
  cluster: MiniCluster;
  controls: TimeControls;
  frames: { previous: MiniSnapshot; current: MiniSnapshot } | null;
  /** One sim tick, keeping the previous snapshot for interpolation. */
  advance(): void;
}

/** Sets up the hero's simulation. Lives outside React so the render loop can own it. */
function createHeroRun(): HeroRun {
  const cluster = createMiniCluster();
  const run: HeroRun = {
    cluster,
    frames: null,
    advance() {
      const current = run.frames?.current ?? cluster.snapshot();
      cluster.tick();
      run.frames = { previous: current, current: cluster.snapshot() };
    },
    controls: createTimeControls({
      step: () => run.advance(),
      reset: () => {
        cluster.sim.reset();
        run.frames = null;
      },
    }),
  };
  return run;
}

/** The interactive hero simulation. */
export function HeroSim() {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [run] = useState(createHeroRun);
  const { cluster } = run;
  const visuals = useRef(createVisuals(SERVERS.length));
  const palette = useRef<ScenePalette | null>(null);
  const statsClock = useRef({ sinceUpdateMs: 0, lastDropped: 0, lastDropAtMs: -Infinity });

  const [up, setUp] = useState(() => SERVERS.map(() => true));
  const [traffic, setTraffic] = useState(DEFAULT_MINI_CONFIG.traffic);
  const [stats, setStats] = useState<HeroStats>({ served: 0, dropped: 0, dropping: false });

  const { playing } = useTimeState(run.controls);

  // Canvas colors come from CSS variables, so re-read them when the theme flips.
  useEffect(() => {
    palette.current = readPalette();
    return subscribeTheme(() => {
      palette.current = readPalette();
    });
  }, []);

  useSimCanvas(canvasRef, {
    tickMs: MINI_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const frame = run.frames;
      palette.current ??= readPalette();
      if (!frame) return;
      updateVisuals(visuals.current, frame.current, frameMs);
      drawScene({
        ctx,
        width,
        height,
        alpha,
        previous: frame.previous,
        current: frame.current,
        visuals: visuals.current,
        palette: palette.current,
        showPackets: !reduceMotion,
      });
      reportStats(frame.current, frameMs);
    },
  });

  function reportStats(snapshot: MiniSnapshot, frameMs: number) {
    const clock = statsClock.current;
    clock.sinceUpdateMs += frameMs;
    if (clock.sinceUpdateMs < STATS_INTERVAL_MS) return;
    clock.sinceUpdateMs = 0;
    if (snapshot.dropped > clock.lastDropped) clock.lastDropAtMs = snapshot.timeMs;
    clock.lastDropped = snapshot.dropped;
    const dropping = snapshot.timeMs - clock.lastDropAtMs < RECENT_DROP_MS;
    setStats((previous) =>
      previous.served === snapshot.served &&
      previous.dropped === snapshot.dropped &&
      previous.dropping === dropping
        ? previous
        : { served: snapshot.served, dropped: snapshot.dropped, dropping },
    );
  }

  function toggleServer(index: number) {
    const next = up.map((value, i) => (i === index ? !value : value));
    cluster.setServerUp(index, next[index] ?? true);
    setUp(next);
  }

  function restoreAll() {
    SERVERS.forEach((_, index) => cluster.setServerUp(index, true));
    setUp(SERVERS.map(() => true));
  }

  function changeTraffic(value: number) {
    cluster.setTraffic(value);
    setTraffic(value);
  }

  const anyDown = up.some((value) => !value);

  return (
    <div className="grid gap-6">
      <div className="relative" style={{ aspectRatio: `${SCENE_WIDTH} / ${SCENE_HEIGHT}` }}>
        <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />
        {SERVERS.map((point, index) => {
          const isUp = up[index] ?? true;
          const hover = (on: boolean) => {
            visuals.current.hovered = on ? index : -1;
          };
          return (
            <button
              key={index}
              type="button"
              onClick={() => toggleServer(index)}
              onPointerEnter={() => hover(true)}
              onPointerLeave={() => hover(false)}
              onFocus={() => hover(true)}
              onBlur={() => hover(false)}
              aria-label={isUp ? `Take server ${index + 1} down` : `Bring server ${index + 1} back`}
              className="absolute size-12 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full focus-visible:outline-offset-0"
              style={{
                left: `${(point.x / SCENE_WIDTH) * 100}%`,
                top: `${(point.y / SCENE_HEIGHT) * 100}%`,
              }}
            />
          );
        })}
      </div>

      <p className="sr-only" aria-live="polite">
        {playing ? '' : 'Paused. '}
        {describeCluster(up, traffic, stats.dropping)}
      </p>

      <div className="grid gap-5">
        <div className="flex min-h-10 items-center gap-3">
          <TimeControlCluster controls={run.controls} />
          <p className="min-w-0 flex-1 text-sm text-mist">
            {anyDown ? 'The balancer skips dead servers.' : 'Tap a server to take it down.'}
          </p>
          <AnimatePresence initial={false}>
            {anyDown && (
              <motion.div
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.92 }}
                transition={motionFor('snappy', reduceMotion)}
              >
                <Button variant="ghost" onClick={restoreAll}>
                  Restore all
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <Slider
          label="Traffic"
          value={traffic}
          min={TRAFFIC_MIN}
          max={TRAFFIC_MAX}
          onChange={changeTraffic}
          format={(value) => `${value} requests/s`}
        />

        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Stat label="Served" value={stats.served} tone="text-storage" />
          <Stat
            label="Dropped"
            value={stats.dropped}
            tone={stats.dropping ? 'text-consensus' : 'text-ink'}
          />
        </dl>
      </div>
    </div>
  );
}

interface StatProps {
  label: string;
  value: number;
  tone: string;
}

/** A small counter tile. */
function Stat({ label, value, tone }: StatProps) {
  return (
    <div className="rounded-soft border border-line px-4 py-3">
      <dt className="text-mist">{label}</dt>
      <dd
        className={`tabular mt-0.5 font-display text-title font-semibold transition-colors duration-500 ${tone}`}
      >
        {value}
      </dd>
    </div>
  );
}
