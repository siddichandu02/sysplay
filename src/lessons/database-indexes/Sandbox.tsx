/**
 * Sandbox for the database indexes lesson. Queries repeat on their own, each
 * one a race between a full scan and the index. The learner adds rows to
 * watch the tree grow and split, and changes what decides the race: how many
 * rows the query finds, how many keys fit on an index page, and whether the
 * index holds the whole row.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import {
  createIndexVisuals,
  drawIndexScene,
  INDEX_SCENE_HEIGHT,
  INDEX_SCENE_WIDTH,
  updateIndexVisuals,
} from '../../render/scenes/indexScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createIndexedTable,
  DEFAULT_TABLE_CONFIG,
  MAX_MATCHES,
  MAX_PAGE_KEYS,
  MAX_ROWS,
  MIN_PAGE_KEYS,
  TABLE_TICK_MS,
  type IndexedTable,
  type TableSnapshot,
} from '../../sim/models/indexedTable';
import { Button } from '../../ui/Button';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { Toggle } from '../../ui/Toggle';
import { plural } from '../../ui/words';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { IndexMetrics } from './challenges';
import { describeIndex } from './narration';
import { createIndexTracker } from './tracker';

/** Rows added by the bigger of the two buttons. */
const BATCH_ROWS = 10;

/** The knobs, as the panel shows them. Reset puts them all back. */
interface Settings {
  matches: number;
  pageKeys: number;
  covering: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  matches: DEFAULT_TABLE_CONFIG.matches,
  pageKeys: DEFAULT_TABLE_CONFIG.pageKeys,
  covering: DEFAULT_TABLE_CONFIG.covering,
};

/** The database indexes lesson's sandbox. */
export default function DatabaseIndexesSandbox({ report }: SandboxProps<IndexMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createIndexVisuals());
  const [tracker] = useState(createIndexTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [latest, setLatest] = useState<TableSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<IndexedTable, TableSnapshot>(createIndexedTable(), {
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
    tickMs: TABLE_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateIndexVisuals(visuals.current, current, frameMs);
      drawIndexScene({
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

  const rows = shown.rows + shown.pendingInserts;
  const tableFull = rows >= MAX_ROWS;

  return (
    <SandboxFrame
      label="Index sandbox"
      controls={run.controls}
      accent="storage"
      aspect={INDEX_SCENE_WIDTH / INDEX_SCENE_HEIGHT}
      narration={describeIndex(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5">
            <p className="text-sm font-medium text-ink">Make something happen</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={tableFull} onClick={() => run.model.insertRows(1)}>
                Add a row
              </Button>
              <Button
                size="sm"
                disabled={tableFull}
                onClick={() => run.model.insertRows(BATCH_ROWS)}
              >
                Add {BATCH_ROWS} rows
              </Button>
              <Button size="sm" onClick={() => run.model.runQuery()}>
                New query
              </Button>
            </div>
            <p className="text-xs text-mist">
              {tableFull
                ? `The table is full at ${MAX_ROWS} rows. Reset to start over.`
                : `${rows} of ${MAX_ROWS} rows in the table.`}
            </p>
          </div>
          <Slider
            label="Rows the query finds"
            value={settings.matches}
            min={1}
            max={MAX_MATCHES}
            onChange={(matches) => {
              run.model.setMatches(matches);
              change({ matches });
            }}
            format={(value) => plural(value, 'row')}
            accent="caching"
          />
          <Slider
            label="Keys on an index page"
            value={settings.pageKeys}
            min={MIN_PAGE_KEYS}
            max={MAX_PAGE_KEYS}
            onChange={(pageKeys) => {
              run.model.setPageKeys(pageKeys);
              change({ pageKeys });
            }}
            format={(value) => `up to ${value}`}
            accent="storage"
          />
          <div className="grid gap-1.5">
            <Toggle
              label="Covering index"
              checked={settings.covering}
              onChange={(covering) => {
                run.model.setCovering(covering);
                change({ covering });
              }}
              accent="storage"
            />
            <p className="text-xs text-mist">
              Keeps every column the query needs in the index, so it never fetches from the table.
            </p>
          </div>
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile size="sm" label="Table pages" value={shown.pages.length} />
          <StatTile
            size="sm"
            label="Index levels"
            value={shown.levels.length}
            tone="text-storage"
          />
          <StatTile size="sm" label="Insert writes" value={shown.insertWrites} />
        </dl>
      }
    />
  );
}
