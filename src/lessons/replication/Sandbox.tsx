/**
 * Sandbox for the replication lesson. Writes stream into the leader and
 * fall to the followers, while whoever wrote something reads it back. The
 * learner sets how far away the followers are, when a write counts as saved
 * and who answers reads, and can take servers down.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import {
  createReplicaVisuals,
  drawReplicaScene,
  REPLICA_SCENE_HEIGHT,
  REPLICA_SCENE_WIDTH,
  updateReplicaVisuals,
} from '../../render/scenes/replicaScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createReplicaSet,
  DEFAULT_REPLICA_CONFIG,
  MAX_DELAY_MS,
  MAX_REPLICA_WRITES,
  MIN_DELAY_MS,
  REPLICA_TICK_MS,
  SERVER_NAMES,
  type ReadFrom,
  type ReplicaSet,
  type ReplicaSnapshot,
  type WaitFor,
} from '../../sim/models/replicaSet';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { ReplicaMetrics } from './challenges';
import { describeReplicas } from './narration';
import { createReplicaTracker } from './tracker';

const DELAY_STEP_MS = 100;

const WAIT_CHOICES: readonly Choice<WaitFor>[] = [
  { value: 'none', label: 'The leader has it', description: 'Instant, but there is one copy.' },
  { value: 'one', label: 'One follower has it', description: 'Waits for the quickest copy.' },
  { value: 'all', label: 'Every follower has it', description: 'Waits for the slowest copy.' },
];

const READ_CHOICES: readonly Choice<ReadFrom>[] = [
  { value: 'leader', label: 'The leader', description: 'Has every write, and all the work.' },
  { value: 'followers', label: 'Any follower', description: 'Shares the work, may be behind.' },
  {
    value: 'caught-up',
    label: 'Followers that have your write',
    description: 'Or the leader, if none has it yet.',
  },
];

/** The knobs, as the panel shows them. Reset puts them all back. */
interface Settings {
  writesPerSecond: number;
  delayMs: number;
  waitFor: WaitFor;
  readFrom: ReadFrom;
}

const DEFAULT_SETTINGS: Settings = {
  writesPerSecond: DEFAULT_REPLICA_CONFIG.writesPerSecond,
  delayMs: DEFAULT_REPLICA_CONFIG.delayMs,
  waitFor: DEFAULT_REPLICA_CONFIG.waitFor,
  readFrom: DEFAULT_REPLICA_CONFIG.readFrom,
};

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The replication lesson's sandbox. */
export default function ReplicationSandbox({ report }: SandboxProps<ReplicaMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createReplicaVisuals());
  const [tracker] = useState(createReplicaTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [latest, setLatest] = useState<ReplicaSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<ReplicaSet, ReplicaSnapshot>(createReplicaSet(), {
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
    tickMs: REPLICA_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateReplicaVisuals(visuals.current, current, frameMs);
      drawReplicaScene({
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

  const { down, leader, leaderless } = shown;
  const leaderReads = shown.results.filter(({ byLeader }) => byLeader).length;
  // The far follower is the one to lose: it shows what waiting for everyone means.
  const follower = shown.servers.filter((server) => !server.leader).at(-1)?.id ?? 2;

  return (
    <SandboxFrame
      label="Replication sandbox"
      controls={run.controls}
      accent="storage"
      aspect={REPLICA_SCENE_WIDTH / REPLICA_SCENE_HEIGHT}
      narration={describeReplicas(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5">
            <p className="text-sm font-medium text-ink">Make something happen</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={down !== null}
                onClick={() => act(() => run.model.crash(leader))}
              >
                Crash the leader
              </Button>
              <Button
                size="sm"
                disabled={down !== null}
                onClick={() => act(() => run.model.crash(follower))}
              >
                Crash a follower
              </Button>
              <Button
                size="sm"
                disabled={down === null || leaderless}
                onClick={() => act(() => run.model.restart())}
              >
                {down === null ? 'Bring it back' : `Bring ${SERVER_NAMES[down]} back`}
              </Button>
            </div>
          </div>
          <ChoiceGroup
            label="A write is saved when"
            choices={WAIT_CHOICES}
            value={settings.waitFor}
            onChange={(waitFor) => {
              run.model.setWaitFor(waitFor);
              change({ waitFor });
            }}
            accent="storage"
          />
          <ChoiceGroup
            label="Reads go to"
            choices={READ_CHOICES}
            value={settings.readFrom}
            onChange={(readFrom) => {
              run.model.setReadFrom(readFrom);
              change({ readFrom });
            }}
            accent="networking"
          />
          <Slider
            label="Writes"
            value={settings.writesPerSecond}
            min={0}
            max={MAX_REPLICA_WRITES}
            onChange={(writesPerSecond) => {
              run.model.setTraffic(writesPerSecond);
              change({ writesPerSecond });
            }}
            format={(value) => `${value} per second`}
            accent="messaging"
          />
          <div className="grid gap-1.5">
            <Slider
              label="Time to reach a follower"
              value={settings.delayMs}
              min={MIN_DELAY_MS}
              max={MAX_DELAY_MS}
              step={DELAY_STEP_MS}
              onChange={(delayMs) => {
                run.model.setDelay(delayMs);
                change({ delayMs });
              }}
              format={seconds}
              accent="storage"
            />
            <p className="text-xs text-mist">
              Server C is further away, so reaching it takes twice as long.
            </p>
          </div>
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="Time to save"
            value={(shown.saveMs ?? 0) / 1000}
            format={(value) => (shown.saveMs === null ? '–' : `${value.toFixed(1)} s`)}
            tone="text-storage"
          />
          <StatTile
            size="sm"
            label="Leader reads"
            value={leaderReads}
            // The stale ones are counted in the scene; this is what avoiding them costs.
            format={(value) =>
              shown.results.length === 0 ? '–' : `${Math.round(value)} of ${shown.results.length}`
            }
            tone="text-networking"
          />
          <StatTile size="sm" label="Saves lost" value={shown.savedLost} tone="text-consensus" />
        </dl>
      }
    />
  );
}
