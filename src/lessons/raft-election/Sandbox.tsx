/**
 * Sandbox for the Raft election lesson. Five servers elect their leader. The
 * learner crashes, freezes and restarts them, and sets how long they wait
 * before they stand for election.
 */
import { useReducedMotion } from 'framer-motion';
import { useId, useRef, useState } from 'react';
import {
  createRaftVisuals,
  drawRaftScene,
  RAFT_SCENE_HEIGHT,
  RAFT_SCENE_WIDTH,
  serverName,
  updateRaftVisuals,
} from '../../render/scenes/raftScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createRaftCluster,
  DEFAULT_RAFT_CONFIG,
  HEARTBEAT_RANGE_MS,
  MAX_SPREAD_MS,
  RAFT_TICK_MS,
  WAIT_RANGE_MS,
  type RaftCluster,
  type RaftSnapshot,
} from '../../sim/models/raft';
import { Button } from '../../ui/Button';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { RaftMetrics } from './challenges';
import { describeRaft } from './narration';
import { createRaftTracker } from './tracker';

/** The knobs, as the panel shows them. Reset puts them all back. */
type Settings = Pick<typeof DEFAULT_RAFT_CONFIG, 'waitMs' | 'spreadMs' | 'heartbeatMs'>;

type Action = 'crashLeader' | 'freezeLeader' | 'crashFollower' | 'bringBack';

const STEP_S = 0.5;
const inSeconds = (value: number) => `${value} s`;

/** The Raft election lesson's sandbox. */
export default function RaftElectionSandbox({ report }: SandboxProps<RaftMetrics>) {
  const reduceMotion = useReducedMotion();
  const serversLabelId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createRaftVisuals());
  const [tracker] = useState(createRaftTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState<Settings>(DEFAULT_RAFT_CONFIG);
  const [latest, setLatest] = useState<RaftSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<RaftCluster, RaftSnapshot>(createRaftCluster(), {
      // Reset puts the system back as it started, so the knobs follow it.
      onReset() {
        tracker.reset();
        setSettings(DEFAULT_RAFT_CONFIG);
        setLatest(null);
      },
    }),
  );
  // What the readouts and the narration describe, refreshed with every report.
  const shown = latest ?? run.frames.current;

  useSimCanvas(canvasRef, {
    tickMs: RAFT_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateRaftVisuals(visuals.current, current, frameMs);
      drawRaftScene({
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

  /** Does something to a server, and lets the buttons know at once. */
  function act(what: Action) {
    run.model[what]();
    // On phones the scene is off screen and asleep while the panel is in use,
    // so the buttons can't wait for the next report.
    setLatest(run.frames.current);
  }

  const { leader, running, servers, lastOutage, leaderlessMs } = shown;
  const missing = servers.find(({ state }) => state !== 'up');
  const followers = running - (leader === null ? 0 : 1);
  const returnLabel = !missing
    ? 'Bring one back'
    : missing.state === 'frozen'
      ? `Wake ${serverName(missing.id)} up`
      : `Bring ${serverName(missing.id)} back`;

  return (
    <SandboxFrame
      label="Raft election sandbox"
      controls={run.controls}
      accent="consensus"
      aspect={RAFT_SCENE_WIDTH / RAFT_SCENE_HEIGHT}
      narration={describeRaft(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5" role="group" aria-labelledby={serversLabelId}>
            <p id={serversLabelId} className="text-sm font-medium text-ink">
              Do something to a server
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={leader === null} onClick={() => act('crashLeader')}>
                Crash the leader
              </Button>
              <Button size="sm" disabled={leader === null} onClick={() => act('freezeLeader')}>
                Freeze the leader
              </Button>
              <Button size="sm" disabled={followers === 0} onClick={() => act('crashFollower')}>
                Crash a follower
              </Button>
              <Button size="sm" disabled={!missing} onClick={() => act('bringBack')}>
                {returnLabel}
              </Button>
            </div>
            <p className="text-sm text-mist">
              A crashed server forgets that it was the leader. A frozen one doesn’t: wait for a new
              leader, pause, then wake it up and look.
            </p>
          </div>
          <Slider
            label="Timers run for at least"
            value={settings.waitMs / 1000}
            min={WAIT_RANGE_MS[0] / 1000}
            max={WAIT_RANGE_MS[1] / 1000}
            step={STEP_S}
            onChange={(seconds) => {
              run.model.setWaitMs(seconds * 1000);
              change({ waitMs: seconds * 1000 });
            }}
            format={inSeconds}
            accent="caching"
          />
          <Slider
            label="Chance adds up to"
            value={settings.spreadMs / 1000}
            min={0}
            max={MAX_SPREAD_MS / 1000}
            step={STEP_S}
            onChange={(seconds) => {
              run.model.setSpreadMs(seconds * 1000);
              change({ spreadMs: seconds * 1000 });
            }}
            format={inSeconds}
            accent="messaging"
          />
          <Slider
            label="A heartbeat every"
            value={settings.heartbeatMs / 1000}
            min={HEARTBEAT_RANGE_MS[0] / 1000}
            max={HEARTBEAT_RANGE_MS[1] / 1000}
            step={STEP_S}
            onChange={(seconds) => {
              run.model.setHeartbeatMs(seconds * 1000);
              change({ heartbeatMs: seconds * 1000 });
            }}
            format={inSeconds}
            accent="networking"
          />
          <p className="text-sm text-mist">
            A timer that is already running keeps its length. Real clusters do all this about twenty
            times faster.
          </p>
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="Term"
            value={shown.term}
            format={(value) => String(Math.round(value))}
          />
          <StatTile
            size="sm"
            label="Time lost"
            // The gap going on now, or else how long the last one was.
            value={(leader === null ? leaderlessMs : (lastOutage?.ms ?? 0)) / 1000}
            format={(value) => `${value.toFixed(1)} s`}
            tone={leader === null ? 'text-caching' : 'text-ink'}
          />
          <StatTile
            size="sm"
            label="Split votes"
            value={shown.splits}
            format={(value) => String(Math.round(value))}
            tone={shown.splits > 0 ? 'text-consensus' : 'text-storage'}
          />
        </dl>
      }
    />
  );
}
