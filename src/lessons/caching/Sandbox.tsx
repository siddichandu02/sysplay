/**
 * Sandbox for the caching lesson. The learner sets traffic, then throws
 * things at the cache (a batch scan, a change in what's popular, a restart)
 * and tunes it to cope: eviction policy, size, TTL, write policy and request
 * coalescing. The canvas shows every key in the cache; readouts, narration
 * and challenge metrics come from the tracker, which reads the same
 * snapshots the canvas draws.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import { chartScroll } from '../../render/chartClock';
import { createCacheRun } from '../../render/scenes/cacheRun';
import {
  CACHE_SCENE_HEIGHT,
  CACHE_SCENE_WIDTH,
  createCacheVisuals,
  drawCacheScene,
  updateCacheVisuals,
} from '../../render/scenes/cacheScene';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  CACHE_TICK_MS,
  DEFAULT_CACHE_CONFIG,
  MAX_CACHE_SLOTS,
  type EvictionPolicy,
  type WriteMode,
} from '../../sim/models/cache';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { Toggle } from '../../ui/Toggle';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { CachingMetrics } from './challenges';
import { describeCache } from './narration';
import { createCacheTracker, type CacheReport } from './tracker';

const TRAFFIC_MIN = 4;
const TRAFFIC_MAX = 24;
const MIN_SLOTS = 2;
const TTL_MAX_SECONDS = 20;
const TTL_STEP_SECONDS = 2;
/** The database counts as struggling past this share of what it can do. */
const DB_BUSY_SHARE = 0.85;

const POLICY_CHOICES: readonly Choice<EvictionPolicy>[] = [
  {
    value: 'lru',
    label: 'Least recently used',
    description: 'Throws out the key nobody has asked for in the longest time.',
  },
  {
    value: 'lfu',
    label: 'Least frequently used',
    description: 'Throws out the key asked for the fewest times.',
  },
];

const WRITE_CHOICES: readonly Choice<WriteMode>[] = [
  {
    value: 'write-through',
    label: 'Write-through',
    description: 'Every write goes to the database straight away.',
  },
  {
    value: 'write-back',
    label: 'Write-back',
    description: 'Writes stay in the cache and are saved when the key leaves.',
  },
];

/** The knobs, as the panel shows them. Reset puts them all back. */
interface Settings {
  traffic: number;
  policy: EvictionPolicy;
  slots: number;
  ttlSeconds: number;
  writeMode: WriteMode;
  coalesce: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  traffic: DEFAULT_CACHE_CONFIG.traffic,
  policy: DEFAULT_CACHE_CONFIG.policy,
  slots: DEFAULT_CACHE_CONFIG.capacity,
  ttlSeconds: DEFAULT_CACHE_CONFIG.ttlMs / 1000,
  writeMode: DEFAULT_CACHE_CONFIG.writeMode,
  coalesce: DEFAULT_CACHE_CONFIG.coalesce,
};

const percent = (share: number) => `${Math.round(share * 100)}%`;
const formatTtl = (seconds: number) => (seconds === 0 ? 'Never expire' : `${seconds} s`);

/** The caching lesson's sandbox. */
export default function CachingSandbox({ report }: SandboxProps<CachingMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createCacheVisuals(DEFAULT_CACHE_CONFIG.capacity));
  const [tracker] = useState(createCacheTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [latest, setLatest] = useState<CacheReport | null>(null);
  const [run] = useState(() =>
    // Reset puts the system back as it started, so the knobs follow it.
    createCacheRun({}, () => {
      tracker.reset();
      setSettings(DEFAULT_SETTINGS);
      setLatest(null);
    }),
  );

  useSimCanvas(canvasRef, {
    tickMs: CACHE_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateCacheVisuals(visuals.current, current, frameMs);
      drawCacheScene({
        ctx,
        width,
        height,
        alpha,
        previous,
        current,
        visuals: visuals.current,
        palette: palette(),
        hitRate: run.hitRate,
        scroll: chartScroll(current.timeMs, CACHE_TICK_MS, alpha),
        animate: !reduceMotion,
      });
      const next = tracker.observe(current, frameMs);
      if (next) {
        setLatest(next);
        report(next.metrics);
      }
    },
  });

  function change(next: Partial<Settings>) {
    setSettings((current) => ({ ...current, ...next }));
  }

  function changeTraffic(value: number) {
    const clamped = Math.min(Math.max(value, TRAFFIC_MIN), TRAFFIC_MAX);
    run.model.setTraffic(clamped);
    change({ traffic: clamped });
  }

  function restartCache() {
    const { timeMs, dropped, traffic } = run.frames.current;
    tracker.markRestart(timeMs, dropped, traffic);
    run.model.restart();
  }

  function shiftPopularity() {
    tracker.markShift(run.frames.current.timeMs);
    run.model.shiftPopularity();
  }

  const metrics = latest?.metrics;
  const scanning = metrics?.scanPhase === 'running';
  const dbBusy = latest ? latest.dbPerSecond / latest.dbCapacity > DB_BUSY_SHARE : false;
  const narration = latest
    ? describeCache(latest)
    : `An empty ${settings.slots}-slot cache sits in front of a database, with ${settings.traffic} requests per second on the way.`;

  return (
    <SandboxFrame
      label="Cache sandbox"
      controls={run.controls}
      accent="caching"
      aspect={CACHE_SCENE_WIDTH / CACHE_SCENE_HEIGHT}
      narration={narration}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <Slider
            label="Traffic"
            value={settings.traffic}
            min={TRAFFIC_MIN}
            max={TRAFFIC_MAX}
            onChange={changeTraffic}
            format={(value) => `${value} requests/s`}
            accent="caching"
          />
          <div className="grid gap-2.5">
            <p className="text-sm font-medium text-ink">Make something happen</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => run.model.startScan()} disabled={scanning}>
                {scanning ? 'Scan running...' : 'Run a batch scan'}
              </Button>
              <Button size="sm" onClick={shiftPopularity}>
                Shift what is popular
              </Button>
              <Button size="sm" onClick={restartCache}>
                Restart the cache
              </Button>
            </div>
          </div>
          <ChoiceGroup
            label="Eviction policy"
            choices={POLICY_CHOICES}
            value={settings.policy}
            onChange={(policy) => {
              run.model.setPolicy(policy);
              change({ policy });
            }}
            accent="caching"
          />
          <Slider
            label="Cache size"
            value={settings.slots}
            min={MIN_SLOTS}
            max={MAX_CACHE_SLOTS}
            onChange={(slots) => {
              run.model.setCapacity(slots);
              change({ slots });
            }}
            format={(value) => `${value} keys`}
            accent="caching"
          />
          <Slider
            label="Time to live"
            value={settings.ttlSeconds}
            min={0}
            max={TTL_MAX_SECONDS}
            step={TTL_STEP_SECONDS}
            onChange={(ttlSeconds) => {
              run.model.setTtl(ttlSeconds * 1000);
              change({ ttlSeconds });
            }}
            format={formatTtl}
            accent="caching"
          />
          <ChoiceGroup
            label="Writes"
            choices={WRITE_CHOICES}
            value={settings.writeMode}
            onChange={(writeMode) => {
              run.model.setWriteMode(writeMode);
              change({ writeMode });
            }}
            accent="messaging"
          />
          <Toggle
            label="Coalesce misses for the same key"
            checked={settings.coalesce}
            onChange={(coalesce) => {
              run.model.setCoalesce(coalesce);
              change({ coalesce });
            }}
            accent="networking"
          />
        </div>
      }
      readouts={
        <div className="grid gap-3">
          <dl className="grid grid-cols-3 gap-3">
            <StatTile
              size="sm"
              label="Hit rate"
              value={metrics?.hitRate ?? 0}
              format={percent}
              tone="text-storage"
            />
            <StatTile
              size="sm"
              label="DB load"
              value={latest?.dbPerSecond ?? 0}
              format={(value) => `${value.toFixed(1)}/s`}
              tone={dbBusy ? 'text-consensus' : 'text-ink'}
            />
            <StatTile
              size="sm"
              label="Dropped"
              value={latest?.dropped ?? 0}
              tone={latest?.dropping ? 'text-consensus' : 'text-ink'}
            />
          </dl>
          <WriteNote writeMode={settings.writeMode} report={latest} />
        </div>
      }
    />
  );
}

/** One line on what write-back is risking, shown once it matters. */
function WriteNote({ writeMode, report }: { writeMode: WriteMode; report: CacheReport | null }) {
  const lost = report?.lostWrites ?? 0;
  if (writeMode === 'write-through' && lost === 0) return null;
  const unsaved = report?.unsaved ?? 0;
  return (
    <p className="text-sm text-mist">
      <span className="text-messaging">
        {unsaved} unsaved {unsaved === 1 ? 'write' : 'writes'}
      </span>{' '}
      in the cache right now
      {lost > 0 ? (
        <>
          , <span className="text-consensus">{lost} lost</span> to restarts
        </>
      ) : null}
      .
    </p>
  );
}
