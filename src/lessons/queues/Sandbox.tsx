/**
 * Sandbox for the queues lesson. The learner sets how fast messages come in
 * and how many consumers work them off, picks what a full queue does, and
 * tips the balance with a rush or slow consumers. The canvas shows the line
 * itself; the readouts show what each choice costs, as waiting, as lost
 * messages or as time the producer spends paused. Narration and challenge
 * metrics come from the tracker, which reads the same snapshots.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import { createQueueRun } from '../../render/scenes/queueRun';
import {
  createQueueVisuals,
  drawQueueScene,
  QUEUE_SCENE_HEIGHT,
  QUEUE_SCENE_WIDTH,
  updateQueueVisuals,
} from '../../render/scenes/queueScene';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  DEFAULT_QUEUE_CONFIG,
  MAX_CAPACITY,
  MAX_CONSUMERS,
  QUEUE_TICK_MS,
  type QueuePolicy,
  type QueueSnapshot,
} from '../../sim/models/workQueue';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { Toggle } from '../../ui/Toggle';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { QueueMetrics } from './challenges';
import { describeQueue } from './narration';
import { createQueueTracker, type QueueReport } from './tracker';

const TRAFFIC_MIN = 1;
const TRAFFIC_MAX = 16;
/** Waits past this are shown in the warning color. */
const LONG_WAIT_MS = 2000;

const POLICY_CHOICES: readonly Choice<QueuePolicy>[] = [
  {
    value: 'keep',
    label: 'Keep everything',
    description: 'No limit. The line grows until memory runs out.',
  },
  {
    value: 'drop',
    label: 'Drop',
    description: 'Messages that find no room are lost.',
  },
  {
    value: 'block',
    label: 'Block',
    description: 'The producer pauses until there is room.',
  },
];

/** The knobs, as the panel shows them. Reset puts them all back. */
interface Settings {
  policy: QueuePolicy;
  capacity: number;
  traffic: number;
  consumers: number;
  slow: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  policy: DEFAULT_QUEUE_CONFIG.policy,
  capacity: DEFAULT_QUEUE_CONFIG.capacity,
  traffic: DEFAULT_QUEUE_CONFIG.traffic,
  consumers: DEFAULT_QUEUE_CONFIG.consumers,
  slow: DEFAULT_QUEUE_CONFIG.slow,
};

const percent = (share: number) => `${Math.round(share * 100)}%`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The latest report and the snapshot it came from, for the readouts and narration. */
interface Latest {
  report: QueueReport;
  snapshot: QueueSnapshot;
}

/** The queues lesson's sandbox. */
export default function QueuesSandbox({ report }: SandboxProps<QueueMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createQueueVisuals(DEFAULT_QUEUE_CONFIG.consumers));
  const [tracker] = useState(createQueueTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [latest, setLatest] = useState<Latest | null>(null);
  const [run] = useState(() =>
    // Reset puts the system back as it started, so the knobs follow it.
    createQueueRun({}, () => {
      tracker.reset();
      setSettings(DEFAULT_SETTINGS);
      setLatest(null);
    }),
  );

  useSimCanvas(canvasRef, {
    tickMs: QUEUE_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateQueueVisuals(visuals.current, current, run.waiting, frameMs);
      drawQueueScene({
        ctx,
        width,
        height,
        alpha,
        previous,
        current,
        visuals: visuals.current,
        waiting: run.waiting,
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

  const unlimited = settings.policy === 'keep';
  const wait = latest?.report.longestWaitMs ?? 0;
  const paused = latest?.report.pausedShare ?? 0;
  const narration = latest
    ? describeQueue(latest.snapshot, latest.report)
    : `A producer sends ${settings.traffic} messages a second into a queue with ${settings.consumers} consumers.`;

  return (
    <SandboxFrame
      label="Queue sandbox"
      controls={run.controls}
      accent="messaging"
      aspect={QUEUE_SCENE_WIDTH / QUEUE_SCENE_HEIGHT}
      narration={narration}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5">
            <p className="text-sm font-medium text-ink">Make something happen</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => run.model.sendRush()}>
                Send a rush
              </Button>
            </div>
            <Toggle
              label="Slow down the consumers"
              checked={settings.slow}
              onChange={(slow) => {
                run.model.setSlow(slow);
                change({ slow });
              }}
              accent="caching"
            />
          </div>
          <Slider
            label="Traffic"
            value={settings.traffic}
            min={TRAFFIC_MIN}
            max={TRAFFIC_MAX}
            onChange={(traffic) => {
              run.model.setTraffic(traffic);
              change({ traffic });
            }}
            format={(value) => `${value} messages/s`}
            accent="networking"
          />
          <Slider
            label="Consumers"
            value={settings.consumers}
            min={1}
            max={MAX_CONSUMERS}
            onChange={(consumers) => {
              run.model.setConsumers(consumers);
              change({ consumers });
            }}
            accent="storage"
          />
          <ChoiceGroup
            label="When the queue is full"
            choices={POLICY_CHOICES}
            value={settings.policy}
            onChange={(policy) => {
              run.model.setPolicy(policy);
              change({ policy });
            }}
            accent="messaging"
          />
          <Slider
            label="Room in the queue"
            value={settings.capacity}
            min={1}
            max={MAX_CAPACITY}
            disabled={unlimited}
            onChange={(capacity) => {
              run.model.setCapacity(capacity);
              change({ capacity });
            }}
            format={(value) =>
              unlimited ? 'No limit' : `${value} ${value === 1 ? 'message' : 'messages'}`
            }
            accent="messaging"
          />
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="Max wait"
            value={wait}
            format={seconds}
            tone={wait > LONG_WAIT_MS ? 'text-caching' : 'text-ink'}
          />
          <StatTile
            size="sm"
            label="Lost"
            value={latest?.report.lost ?? 0}
            tone={latest?.report.losing ? 'text-consensus' : 'text-ink'}
          />
          <StatTile
            size="sm"
            label="Paused"
            value={paused}
            format={percent}
            tone={paused > 0 ? 'text-caching' : 'text-ink'}
          />
        </dl>
      }
    />
  );
}
