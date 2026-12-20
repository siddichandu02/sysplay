/**
 * Sandbox for the Raft log lesson. Clients write all the time, and five
 * servers keep the same log. The learner cuts the network, crashes servers
 * and watches what gets confirmed and what is thrown away.
 */
import { useReducedMotion } from 'framer-motion';
import { useId, useRef, useState } from 'react';
import {
  createLogVisuals,
  drawLogScene,
  LOG_SCENE_HEIGHT,
  LOG_SCENE_WIDTH,
  updateLogVisuals,
} from '../../render/scenes/raftLogScene';
import { serverName } from '../../render/scenes/raftScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createLogCluster,
  DEFAULT_LOG_CONFIG,
  LOG_TICK_MS,
  WRITE_RANGE,
  type LogCluster,
  type LogSnapshot,
} from '../../sim/models/raftLog';
import { Button } from '../../ui/Button';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { LogMetrics } from './challenges';
import { describeLog } from './narration';
import { createLogTracker } from './tracker';

type Action =
  'cutOffLeader' | 'cutOffFollowers' | 'reconnect' | 'crashLeader' | 'crashFollower' | 'bringBack';

const whole = (value: number) => String(Math.round(value));

/** The Raft log lesson's sandbox. */
export default function RaftLogSandbox({ report }: SandboxProps<LogMetrics>) {
  const reduceMotion = useReducedMotion();
  const networkLabelId = useId();
  const serversLabelId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createLogVisuals());
  const [tracker] = useState(createLogTracker);
  const palette = usePalette();
  const [writesPerSecond, setWritesPerSecond] = useState(DEFAULT_LOG_CONFIG.writesPerSecond);
  const [latest, setLatest] = useState<LogSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<LogCluster, LogSnapshot>(createLogCluster(), {
      // Reset puts the system back as it started, so the slider follows it.
      onReset() {
        tracker.reset();
        setWritesPerSecond(DEFAULT_LOG_CONFIG.writesPerSecond);
        setLatest(null);
      },
    }),
  );
  // What the readouts and the narration describe, refreshed with every report.
  const shown = latest ?? run.frames.current;

  useSimCanvas(canvasRef, {
    tickMs: LOG_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateLogVisuals(visuals.current, current, frameMs);
      drawLogScene({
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

  /** Does something to the cluster, and lets the buttons know at once. */
  function act(what: Action) {
    run.model[what]();
    // On phones the scene is off screen and asleep while the panel is in use,
    // so the buttons can't wait for the next report.
    setLatest(run.frames.current);
  }

  const { leader, cut, servers } = shown;
  const missing = servers.find(({ up }) => !up);
  const followers = servers.filter(({ up, role }) => up && role !== 'leader').length;
  const uncuttable = cut || leader === null;

  return (
    <SandboxFrame
      label="Raft log sandbox"
      controls={run.controls}
      accent="consensus"
      aspect={LOG_SCENE_WIDTH / LOG_SCENE_HEIGHT}
      narration={describeLog(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5" role="group" aria-labelledby={networkLabelId}>
            <p id={networkLabelId} className="text-sm font-medium text-ink">
              Cut the network
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={uncuttable} onClick={() => act('cutOffLeader')}>
                Cut off the leader and one more
              </Button>
              <Button size="sm" disabled={uncuttable} onClick={() => act('cutOffFollowers')}>
                Cut off two followers
              </Button>
              <Button size="sm" disabled={!cut} onClick={() => act('reconnect')}>
                Reconnect
              </Button>
            </div>
            <p className="text-sm text-mist">
              Nothing gets across a cut. There are clients on both sides, and they keep writing to
              any leader they can reach.
            </p>
          </div>
          <div className="grid gap-2.5" role="group" aria-labelledby={serversLabelId}>
            <p id={serversLabelId} className="text-sm font-medium text-ink">
              Crash a server
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={leader === null} onClick={() => act('crashLeader')}>
                Crash the leader
              </Button>
              <Button size="sm" disabled={followers === 0} onClick={() => act('crashFollower')}>
                Crash a follower
              </Button>
              <Button size="sm" disabled={!missing} onClick={() => act('bringBack')}>
                {missing ? `Bring ${serverName(missing.id)} back` : 'Bring one back'}
              </Button>
            </div>
            <p className="text-sm text-mist">
              The log is on disk, so a server that comes back still has what it had.
            </p>
          </div>
          <Slider
            label="Writes per second"
            value={writesPerSecond}
            min={WRITE_RANGE[0]}
            max={WRITE_RANGE[1]}
            step={0.5}
            onChange={(perSecond) => {
              run.model.setWritesPerSecond(perSecond);
              setWritesPerSecond(perSecond);
            }}
            accent="networking"
          />
          <p className="text-sm text-mist">
            The number in a write is the term of the leader that took it. Each term has its own
            color.
          </p>
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="Confirmed"
            value={shown.confirmed}
            format={whole}
            tone="text-storage"
          />
          <StatTile
            size="sm"
            label="Waiting"
            value={shown.waiting}
            format={whole}
            tone={shown.waiting > 5 ? 'text-caching' : 'text-ink'}
          />
          <StatTile
            size="sm"
            label="Thrown away"
            value={shown.discarded}
            format={whole}
            tone={shown.discarded > 0 ? 'text-consensus' : 'text-ink'}
          />
        </dl>
      }
    />
  );
}
