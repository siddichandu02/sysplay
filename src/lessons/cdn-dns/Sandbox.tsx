/**
 * Sandbox for the CDN and DNS lesson. Visitors in three cities get a site
 * from edges near them, and the learner breaks edges, ships updates, launches
 * a file and tunes how long copies and DNS answers live.
 */
import { useReducedMotion } from 'framer-motion';
import { useId, useRef, useState } from 'react';
import {
  createEdgeVisuals,
  drawEdgeScene,
  EDGE_SCENE_HEIGHT,
  EDGE_SCENE_WIDTH,
  updateEdgeVisuals,
} from '../../render/scenes/edgeScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  CITY_NAMES,
  createEdgeNetwork,
  DEFAULT_EDGE_CONFIG,
  DNS_TTL_RANGE,
  EDGE_TICK_MS,
  EDGE_TTL_RANGE,
  LAUNCH_MS,
  VISITOR_RANGE,
  type CityIndex,
  type EdgeNetwork,
  type EdgeSnapshot,
} from '../../sim/models/edgeNetwork';
import { Button } from '../../ui/Button';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { Toggle } from '../../ui/Toggle';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { EdgeMetrics } from './challenges';
import { describeNetwork } from './narration';
import { createEdgeTracker } from './tracker';

const EDGES: readonly CityIndex[] = [0, 1, 2];

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;
const percent = (share: number) => `${Math.round(share * 100)}%`;
const millis = (ms: number) => `${Math.round(ms / 10) * 10} ms`;
const perSecond = (count: number) => `${count.toFixed(1)}/s`;

/** The CDN and DNS lesson's sandbox. */
export default function EdgeSandbox({ report }: SandboxProps<EdgeMetrics>) {
  const reduceMotion = useReducedMotion();
  const edgesLabelId = useId();
  const siteLabelId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createEdgeVisuals());
  const [tracker] = useState(createEdgeTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_EDGE_CONFIG);
  const [latest, setLatest] = useState<EdgeSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<EdgeNetwork, EdgeSnapshot>(createEdgeNetwork(), {
      // Reset puts the system back as it started, so the controls follow it.
      onReset() {
        tracker.reset();
        setSettings(DEFAULT_EDGE_CONFIG);
        setLatest(null);
      },
    }),
  );
  // What the readouts and the narration describe, refreshed with every report.
  const shown = latest ?? run.frames.current;
  const anyBroken = shown.edges.some(({ state }) => state !== 'up');

  useSimCanvas(canvasRef, {
    tickMs: EDGE_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateEdgeVisuals(visuals.current, current, frameMs);
      drawEdgeScene({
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

  /** Changes something about the network, and lets the panel know at once. */
  function act(change: (network: EdgeNetwork) => void) {
    change(run.model);
    // On phones the scene is off screen and asleep while the panel is in use,
    // so the buttons can't wait for the next report.
    setLatest(run.frames.current);
  }

  return (
    <SandboxFrame
      label="Edge network sandbox"
      controls={run.controls}
      accent="networking"
      aspect={EDGE_SCENE_WIDTH / EDGE_SCENE_HEIGHT}
      narration={describeNetwork(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5" role="group" aria-labelledby={edgesLabelId}>
            <p id={edgesLabelId} className="text-sm font-medium text-ink">
              Break an edge
            </p>
            <div className="flex flex-wrap gap-2">
              {EDGES.map((edge) => {
                const state = shown.edges[edge]?.state;
                const name = CITY_NAMES[edge];
                return state === 'down' ? (
                  <Button
                    key={edge}
                    size="sm"
                    onClick={() => act((network) => network.repairEdge(edge))}
                  >
                    Repair {name.toLowerCase()}
                  </Button>
                ) : (
                  <Button
                    key={edge}
                    size="sm"
                    disabled={anyBroken}
                    onClick={() => act((network) => network.breakEdge(edge))}
                  >
                    Break {name.toLowerCase()}
                  </Button>
                );
              })}
            </div>
          </div>
          <Slider
            label="DNS answers live"
            value={settings.dnsTtlMs}
            min={DNS_TTL_RANGE[0]}
            max={DNS_TTL_RANGE[1]}
            step={1000}
            format={seconds}
            onChange={(dnsTtlMs) => {
              run.model.setDnsTtl(dnsTtlMs);
              setSettings((before) => ({ ...before, dnsTtlMs }));
            }}
            accent="networking"
          />
          <Slider
            label="Copies at the edges live"
            value={settings.edgeTtlMs}
            min={EDGE_TTL_RANGE[0]}
            max={EDGE_TTL_RANGE[1]}
            step={1000}
            format={seconds}
            onChange={(edgeTtlMs) => {
              run.model.setEdgeTtl(edgeTtlMs);
              setSettings((before) => ({ ...before, edgeTtlMs }));
            }}
            accent="storage"
          />
          <div className="grid gap-2.5" role="group" aria-labelledby={siteLabelId}>
            <p id={siteLabelId} className="text-sm font-medium text-ink">
              The site
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => act((network) => network.publish())}>
                Publish an update
              </Button>
              <Button size="sm" onClick={() => act((network) => network.purge())}>
                Purge the edges
              </Button>
              <Button
                size="sm"
                disabled={shown.launching}
                onClick={() => act((network) => network.launch())}
              >
                Launch a new file
              </Button>
            </div>
          </div>
          <Toggle
            label="Request coalescing: one trip to the origin per file"
            checked={settings.coalesce}
            onChange={(coalesce) => {
              act((network) => network.setCoalesce(coalesce));
              setSettings((before) => ({ ...before, coalesce }));
            }}
            accent="messaging"
          />
          <Slider
            label="Visitors in each city"
            value={settings.visitorsPerSecond}
            min={VISITOR_RANGE[0]}
            max={VISITOR_RANGE[1]}
            step={0.5}
            format={(count) => `${count.toFixed(1)} per second`}
            onChange={(visitorsPerSecond) => {
              run.model.setVisitorsPerSecond(visitorsPerSecond);
              setSettings((before) => ({ ...before, visitorsPerSecond }));
            }}
            accent="networking"
          />
          <p className="text-sm text-mist">
            Everything travels at the same speed, so a long arc is a slow trip. A launch triples the
            visitors for {seconds(LAUNCH_MS)}, all asking for the new file.
          </p>
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="From the edges"
            value={shown.hitShare}
            format={percent}
            tone="text-storage"
          />
          <StatTile
            size="sm"
            label="Far city waits"
            value={shown.farWaitMs}
            format={millis}
            tone="text-ink"
          />
          <StatTile
            size="sm"
            label="Origin load"
            value={shown.originPerSecond}
            format={perSecond}
            tone={shown.originPerSecond > 3 ? 'text-caching' : 'text-ink'}
          />
        </dl>
      }
    />
  );
}
