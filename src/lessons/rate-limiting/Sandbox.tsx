/**
 * Sandbox for the rate limiting lesson. The learner picks an algorithm and
 * its limit, then throws traffic at it (a burst, a burst timed across a
 * window edge, spiky traffic) and watches what gets through to the server.
 * The canvas shows the limiter's insides and a timeline of every decision;
 * readouts, narration and challenge metrics come from the tracker, which
 * reads the same snapshots the canvas draws.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import { createLimiterRun } from '../../render/scenes/limiterRun';
import {
  createLimiterVisuals,
  drawLimiterScene,
  LIMITER_SCENE_HEIGHT,
  LIMITER_SCENE_WIDTH,
  updateLimiterVisuals,
} from '../../render/scenes/limiterScene';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  DEFAULT_LIMITER_CONFIG,
  LIMITER_TICK_MS,
  MAX_LIMIT,
  type LimiterAlgorithm,
  type LimiterSnapshot,
} from '../../sim/models/rateLimiter';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { Toggle } from '../../ui/Toggle';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { RateLimitMetrics } from './challenges';
import { describeLimiter } from './narration';
import { createLimiterTracker, type LimiterReport } from './tracker';

const TRAFFIC_MIN = 1;
const TRAFFIC_MAX = 20;

const ALGORITHM_CHOICES: readonly Choice<LimiterAlgorithm>[] = [
  {
    value: 'fixed-window',
    label: 'Fixed window',
    description: 'Counts requests in each whole second and starts over on the next.',
  },
  {
    value: 'sliding-window',
    label: 'Sliding window',
    description: 'Counts requests in the last second, whenever now is.',
  },
  {
    value: 'token-bucket',
    label: 'Token bucket',
    description: 'Each request spends a token; tokens drip back in and can be saved up.',
  },
  {
    value: 'leaky-bucket',
    label: 'Leaky bucket',
    description: 'Requests wait in line and leave at a steady pace.',
  },
];

/** The knobs, as the panel shows them. Reset puts them all back. */
interface Settings {
  algorithm: LimiterAlgorithm;
  limit: number;
  burst: number;
  traffic: number;
  spiky: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  algorithm: DEFAULT_LIMITER_CONFIG.algorithm,
  limit: DEFAULT_LIMITER_CONFIG.limit,
  burst: DEFAULT_LIMITER_CONFIG.burst,
  traffic: DEFAULT_LIMITER_CONFIG.traffic,
  spiky: DEFAULT_LIMITER_CONFIG.spiky,
};

/** What the bucket size slider means for each algorithm. */
function formatBurst(algorithm: LimiterAlgorithm, value: number): string {
  if (algorithm === 'token-bucket') return `${value} ${value === 1 ? 'token' : 'tokens'}`;
  if (algorithm === 'leaky-bucket') return `${value} ${value === 1 ? 'place' : 'places'} in line`;
  return 'Windows have no bucket';
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** The latest report and the snapshot it came from, for the readouts and narration. */
interface Latest {
  report: LimiterReport;
  snapshot: LimiterSnapshot;
}

/** The rate limiting lesson's sandbox. */
export default function RateLimitingSandbox({ report }: SandboxProps<RateLimitMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createLimiterVisuals(DEFAULT_LIMITER_CONFIG.burst));
  const [tracker] = useState(createLimiterTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [latest, setLatest] = useState<Latest | null>(null);
  const [run] = useState(() =>
    // Reset puts the system back as it started, so the knobs follow it.
    createLimiterRun({}, () => {
      tracker.reset();
      setSettings(DEFAULT_SETTINGS);
      setLatest(null);
    }),
  );

  useSimCanvas(canvasRef, {
    tickMs: LIMITER_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateLimiterVisuals(visuals.current, current, frameMs);
      drawLimiterScene({
        ctx,
        width,
        height,
        alpha,
        previous,
        current,
        visuals: visuals.current,
        palette: palette(),
        animate: !reduceMotion,
      });
      const next = tracker.observe(current, frameMs);
      if (next) {
        setLatest({ report: next, snapshot: current });
        report(next.metrics);
      }
    },
  });

  function change(next: Partial<Settings>) {
    setSettings((current) => ({ ...current, ...next }));
  }

  function sendBurst() {
    tracker.markBurst(run.frames.current);
    run.model.sendBurst();
  }

  function sendEdgeBurst() {
    tracker.markEdge(run.frames.current);
    run.model.sendEdgeBurst();
  }

  const bucketed = settings.algorithm === 'token-bucket' || settings.algorithm === 'leaky-bucket';
  const busiest = latest?.report.busiest ?? 0;
  const narration = latest
    ? describeLimiter(latest.snapshot, latest.report)
    : `A rate limiter allows ${settings.limit} requests a second in front of a server; clients send ${settings.traffic} a second.`;

  return (
    <SandboxFrame
      label="Rate limiter sandbox"
      controls={run.controls}
      accent="messaging"
      aspect={LIMITER_SCENE_WIDTH / LIMITER_SCENE_HEIGHT}
      narration={narration}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5">
            <p className="text-sm font-medium text-ink">Make something happen</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={sendBurst}>
                Send a burst
              </Button>
              <Button size="sm" onClick={sendEdgeBurst}>
                Burst at the window edge
              </Button>
            </div>
            <Toggle
              label="Spiky traffic"
              checked={settings.spiky}
              onChange={(spiky) => {
                run.model.setSpiky(spiky);
                change({ spiky });
              }}
              accent="caching"
            />
          </div>
          <ChoiceGroup
            label="Algorithm"
            choices={ALGORITHM_CHOICES}
            value={settings.algorithm}
            onChange={(algorithm) => {
              run.model.setAlgorithm(algorithm);
              change({ algorithm });
            }}
            accent="messaging"
          />
          <Slider
            label="Limit"
            value={settings.limit}
            min={1}
            max={MAX_LIMIT}
            onChange={(limit) => {
              run.model.setLimit(limit);
              change({ limit });
            }}
            format={(value) => `${value} a second`}
            accent="messaging"
          />
          <Slider
            label="Bucket size"
            value={settings.burst}
            min={1}
            max={MAX_LIMIT}
            disabled={!bucketed}
            onChange={(burst) => {
              run.model.setBurst(burst);
              change({ burst });
            }}
            format={(value) => formatBurst(settings.algorithm, value)}
            accent="messaging"
          />
          <Slider
            label="Steady traffic"
            value={settings.traffic}
            min={TRAFFIC_MIN}
            max={TRAFFIC_MAX}
            onChange={(traffic) => {
              run.model.setTraffic(traffic);
              change({ traffic });
            }}
            format={(value) => `${value} requests/s`}
            accent="networking"
          />
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="Turned away"
            value={latest?.report.rejectedShare ?? 0}
            format={percent}
            tone={(latest?.report.rejectedShare ?? 0) > 0 ? 'text-caching' : 'text-ink'}
          />
          <StatTile
            size="sm"
            label="Busiest second"
            value={busiest}
            tone={busiest > settings.limit ? 'text-consensus' : 'text-ink'}
          />
          <StatTile
            size="sm"
            label="Server drops"
            value={latest?.report.serverDrops ?? 0}
            tone={latest?.report.dropping ? 'text-consensus' : 'text-ink'}
          />
        </dl>
      }
    />
  );
}
