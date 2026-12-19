/**
 * Sandbox for the sharding lesson. 120 keys sit at fixed places on a hash
 * ring and their color is the server that holds them. The learner adds and
 * removes servers, switches the placement rule, cuts the ring finer, and
 * makes one key go viral.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import {
  createShardVisuals,
  drawShardScene,
  SHARD_SCENE_HEIGHT,
  SHARD_SCENE_WIDTH,
  updateShardVisuals,
} from '../../render/scenes/shardScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createShardRing,
  DEFAULT_SHARD_CONFIG,
  KEY_COUNT,
  MAX_HOT_COPIES,
  MAX_POINTS,
  MAX_SHARD_TRAFFIC,
  MAX_SHARDS,
  MIN_SHARDS,
  SHARD_TICK_MS,
  type Placement,
  type ShardRing,
  type ShardSnapshot,
} from '../../sim/models/shardRing';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { Toggle } from '../../ui/Toggle';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { ShardMetrics } from './challenges';
import { describeShards } from './narration';
import { createShardTracker } from './tracker';

const PLACEMENT_CHOICES: readonly Choice<Placement>[] = [
  {
    value: 'remainder',
    label: 'Remainder',
    description: 'Divide its hash by the number of servers.',
  },
  { value: 'ring', label: 'Hash ring', description: 'Take the next server point clockwise.' },
];

/** The knobs, as the panel shows them. Reset puts them all back. */
interface Settings {
  placement: Placement;
  pointsPerServer: number;
  requestsPerSecond: number;
  hot: boolean;
  hotCopies: number;
}

const DEFAULT_SETTINGS: Settings = {
  placement: DEFAULT_SHARD_CONFIG.placement,
  pointsPerServer: DEFAULT_SHARD_CONFIG.pointsPerServer,
  requestsPerSecond: DEFAULT_SHARD_CONFIG.requestsPerSecond,
  hot: DEFAULT_SHARD_CONFIG.hot,
  hotCopies: DEFAULT_SHARD_CONFIG.hotCopies,
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The sharding lesson's sandbox. */
export default function ShardingSandbox({ report }: SandboxProps<ShardMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createShardVisuals());
  const [tracker] = useState(createShardTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [latest, setLatest] = useState<ShardSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<ShardRing, ShardSnapshot>(createShardRing(), {
      // Reset puts the system back as it started, so the knobs follow it.
      onReset() {
        tracker.reset();
        setSettings(DEFAULT_SETTINGS);
        setLatest(null);
      },
    }),
  );
  // What the readouts and the narration describe, refreshed with every report.
  const shown = latest ?? run.frames.current;

  useSimCanvas(canvasRef, {
    tickMs: SHARD_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateShardVisuals(visuals.current, current, frameMs);
      drawShardScene({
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
      const metrics = tracker.observe(current, frameMs);
      if (metrics) {
        setLatest(current);
        report(metrics);
      }
    },
  });

  function change(next: Partial<Settings>) {
    setSettings((current) => ({ ...current, ...next }));
  }

  /** Changes the servers, and lets the buttons know at once. */
  function act(input: () => void) {
    input();
    // On phones the scene is off screen and asleep while the panel is in use,
    // so the buttons can't wait for the next report.
    setLatest(run.frames.current);
  }

  return (
    <SandboxFrame
      label="Sharding sandbox"
      controls={run.controls}
      accent="storage"
      aspect={SHARD_SCENE_WIDTH / SHARD_SCENE_HEIGHT}
      narration={describeShards(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5">
            <p className="text-sm font-medium text-ink">Change the number of servers</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={shown.activeCount >= MAX_SHARDS}
                onClick={() => act(() => run.model.addServer())}
              >
                Add a server
              </Button>
              <Button
                size="sm"
                disabled={shown.activeCount <= MIN_SHARDS}
                onClick={() => act(() => run.model.removeServer())}
              >
                Remove a server
              </Button>
            </div>
          </div>
          <ChoiceGroup
            label="Which server gets a key"
            choices={PLACEMENT_CHOICES}
            value={settings.placement}
            onChange={(placement) => {
              run.model.setPlacement(placement);
              change({ placement });
            }}
            accent="storage"
          />
          <Slider
            label="Points per server"
            value={settings.pointsPerServer}
            min={1}
            max={MAX_POINTS}
            disabled={settings.placement !== 'ring'}
            onChange={(pointsPerServer) => {
              run.model.setPoints(pointsPerServer);
              change({ pointsPerServer });
            }}
            format={(value) => plural(value, 'point')}
            accent="storage"
          />
          <div className="grid gap-4">
            <Toggle
              label="One key goes viral"
              checked={settings.hot}
              onChange={(hot) => {
                run.model.setHot(hot);
                change({ hot });
              }}
              accent="consensus"
            />
            <Slider
              label="Keep the viral key on"
              value={settings.hotCopies}
              min={1}
              max={MAX_HOT_COPIES}
              disabled={!settings.hot}
              onChange={(hotCopies) => {
                run.model.setHotCopies(hotCopies);
                change({ hotCopies });
              }}
              format={(value) => plural(value, 'server')}
              accent="consensus"
            />
          </div>
          <Slider
            label="Requests"
            value={settings.requestsPerSecond}
            min={0}
            max={MAX_SHARD_TRAFFIC}
            onChange={(requestsPerSecond) => {
              run.model.setTraffic(requestsPerSecond);
              change({ requestsPerSecond });
            }}
            format={(value) => `${value} per second`}
            accent="networking"
          />
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="Keys moved"
            value={shown.lastChange?.moved ?? 0}
            format={(value) => (shown.lastChange ? `${Math.round(value)} of ${KEY_COUNT}` : '–')}
            tone="text-caching"
          />
          <StatTile
            size="sm"
            label="Fullest server"
            value={Math.max(...shown.servers.map(({ keys }) => keys))}
            format={(value) => plural(Math.round(value), 'key')}
            tone="text-storage"
          />
          <StatTile
            size="sm"
            label="Turned away"
            value={shown.refusedPerSecond}
            format={(value) => `${value.toFixed(1)}/s`}
            tone="text-consensus"
          />
        </dl>
      }
    />
  );
}
