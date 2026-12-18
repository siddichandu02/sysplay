/**
 * Sandbox for the LSM trees lesson. Writes stream into memory and settle on
 * disk in layers while lookups dig for keys on their own. The learner sets
 * how fast writes come, how eagerly tables are merged and what lookups ask
 * for, and can crash the server with or without its log.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import {
  createLsmVisuals,
  drawLsmScene,
  LSM_SCENE_HEIGHT,
  LSM_SCENE_WIDTH,
  updateLsmVisuals,
} from '../../render/scenes/lsmScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createLsmTree,
  DEFAULT_LSM_CONFIG,
  LSM_TICK_MS,
  MAX_MERGE_AT,
  MAX_WRITES_PER_SECOND,
  MIN_MERGE_AT,
  type LookupTarget,
  type LsmSnapshot,
  type LsmTree,
} from '../../sim/models/lsmTree';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { Toggle } from '../../ui/Toggle';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { LsmMetrics } from './challenges';
import { describeLsm } from './narration';
import { createLsmTracker } from './tracker';

/** Values written by the burst button: enough for two new tables. */
const BURST_WRITES = 20;

const TARGET_CHOICES: readonly Choice<LookupTarget>[] = [
  { value: 'recent', label: 'Just written', description: 'Keys from the last few writes.' },
  { value: 'any', label: 'Any key', description: 'Old and new keys alike.' },
  { value: 'missing', label: 'Not there', description: 'Keys nobody ever wrote.' },
];

/** The knobs, as the panel shows them. Reset puts them all back. */
interface Settings {
  writesPerSecond: number;
  merging: boolean;
  mergeAt: number;
  bloomFilters: boolean;
  logging: boolean;
  target: LookupTarget;
}

const DEFAULT_SETTINGS: Settings = {
  writesPerSecond: DEFAULT_LSM_CONFIG.writesPerSecond,
  merging: DEFAULT_LSM_CONFIG.merging,
  mergeAt: DEFAULT_LSM_CONFIG.mergeAt,
  bloomFilters: DEFAULT_LSM_CONFIG.bloomFilters,
  logging: DEFAULT_LSM_CONFIG.logging,
  target: DEFAULT_LSM_CONFIG.target,
};

/** The LSM trees lesson's sandbox. */
export default function LsmTreesSandbox({ report }: SandboxProps<LsmMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createLsmVisuals());
  const [tracker] = useState(createLsmTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [latest, setLatest] = useState<LsmSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<LsmTree, LsmSnapshot>(createLsmTree(), {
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
    tickMs: LSM_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateLsmVisuals(visuals.current, current, frameMs);
      drawLsmScene({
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

  const down = shown.outage !== null;

  return (
    <SandboxFrame
      label="LSM tree sandbox"
      controls={run.controls}
      accent="storage"
      aspect={LSM_SCENE_WIDTH / LSM_SCENE_HEIGHT}
      narration={describeLsm(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5">
            <p className="text-sm font-medium text-ink">Make something happen</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={down} onClick={() => run.model.burst(BURST_WRITES)}>
                Write {BURST_WRITES} at once
              </Button>
              <Button
                size="sm"
                disabled={down || shown.tables.length < 2}
                onClick={() => run.model.mergeAll()}
              >
                Merge all
              </Button>
              <Button size="sm" disabled={down} onClick={() => run.model.crash()}>
                Crash the server
              </Button>
            </div>
          </div>
          <Slider
            label="Writes"
            value={settings.writesPerSecond}
            min={0}
            max={MAX_WRITES_PER_SECOND}
            onChange={(writesPerSecond) => {
              run.model.setTraffic(writesPerSecond);
              change({ writesPerSecond });
            }}
            format={(value) => `${value} per second`}
            accent="messaging"
          />
          <ChoiceGroup
            label="Lookups ask for"
            choices={TARGET_CHOICES}
            value={settings.target}
            onChange={(target) => {
              run.model.setTarget(target);
              change({ target });
            }}
            accent="caching"
          />
          <div className="grid gap-4">
            <Toggle
              label="Merge tables"
              checked={settings.merging}
              onChange={(merging) => {
                run.model.setMerging(merging);
                change({ merging });
              }}
              accent="storage"
            />
            <Slider
              label="Tables it takes to merge"
              value={settings.mergeAt}
              min={MIN_MERGE_AT}
              max={MAX_MERGE_AT}
              disabled={!settings.merging}
              onChange={(mergeAt) => {
                run.model.setMergeAt(mergeAt);
                change({ mergeAt });
              }}
              format={(value) => `${value} tables`}
              accent="storage"
            />
            <p className="text-xs text-mist">
              Merging early keeps lookups short, but writes the same values to disk more often.
            </p>
          </div>
          <div className="grid gap-1.5">
            <Toggle
              label="Bloom filters"
              checked={settings.bloomFilters}
              onChange={(bloomFilters) => {
                run.model.setBloomFilters(bloomFilters);
                change({ bloomFilters });
              }}
              accent="storage"
            />
            <p className="text-xs text-mist">Lets lookups skip tables that cannot have the key.</p>
          </div>
          <div className="grid gap-1.5">
            <Toggle
              label="Write to the log"
              checked={settings.logging}
              onChange={(logging) => {
                run.model.setLogging(logging);
                change({ logging });
              }}
              accent="storage"
            />
            <p className="text-xs text-mist">Keeps what is in memory safe if the server crashes.</p>
          </div>
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile size="sm" label="Tables" value={shown.tables.length} />
          <StatTile
            size="sm"
            label="Avg. reads"
            value={shown.averageReads}
            format={(value) => value.toFixed(1)}
            tone="text-caching"
          />
          <StatTile
            size="sm"
            label="Disk writes"
            value={shown.writeCost ?? 0}
            // How often each value is written to a table; merging writes it again.
            format={(value) => (shown.writeCost === null ? '–' : `${value.toFixed(1)}x`)}
            tone="text-storage"
          />
        </dl>
      }
    />
  );
}
