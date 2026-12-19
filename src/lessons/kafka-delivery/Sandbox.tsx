/**
 * Sandbox for the Kafka delivery lesson. A consumer group charges cards. The
 * learner decides when consumers save their place and whether they look a
 * payment up first, then starts, stops, crashes and freezes them.
 */
import { useReducedMotion } from 'framer-motion';
import { useId, useRef, useState } from 'react';
import {
  createGroupVisuals,
  drawGroupScene,
  GROUP_SCENE_HEIGHT,
  GROUP_SCENE_WIDTH,
  updateGroupVisuals,
} from '../../render/scenes/groupScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  CONSUMER_SLOTS,
  createConsumerGroup,
  DEFAULT_GROUP_CONFIG,
  FREEZE_MS,
  GROUP_TICK_MS,
  MAX_GROUP_TRAFFIC,
  MAX_SAVE_EVERY,
  TIMEOUT_RANGE_MS,
  type ConsumerGroup,
  type GroupSnapshot,
  type HandoverStyle,
  type SaveWhen,
} from '../../sim/models/consumerGroup';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { Toggle } from '../../ui/Toggle';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { GroupMetrics } from './challenges';
import { describeGroup } from './narration';
import { createGroupTracker } from './tracker';

const SAVE_CHOICES: readonly Choice<SaveWhen>[] = [
  { value: 'after', label: 'After charging', description: 'A crash can repeat payments.' },
  { value: 'before', label: 'Before charging', description: 'A crash can skip payments.' },
];

const HANDOVER_CHOICES: readonly Choice<HandoverStyle>[] = [
  { value: 'all', label: 'Stop everybody', description: 'Then share everything out again.' },
  { value: 'moved', label: 'Stop only what moves', description: 'The others keep reading.' },
];

/** The knobs, as the panel shows them. Reset puts them all back. */
type Settings = Pick<
  typeof DEFAULT_GROUP_CONFIG,
  'messagesPerSecond' | 'saveWhen' | 'saveEvery' | 'checkFirst' | 'handoverStyle' | 'timeoutMs'
>;

const TIMEOUT_STEP_S = 0.5;

/** The Kafka delivery lesson's sandbox. */
export default function KafkaDeliverySandbox({ report }: SandboxProps<GroupMetrics>) {
  const reduceMotion = useReducedMotion();
  const teamLabelId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createGroupVisuals());
  const [tracker] = useState(createGroupTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState<Settings>(DEFAULT_GROUP_CONFIG);
  const [latest, setLatest] = useState<GroupSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<ConsumerGroup, GroupSnapshot>(createConsumerGroup(), {
      // Reset puts the system back as it started, so the knobs follow it.
      onReset() {
        tracker.reset();
        setSettings(DEFAULT_GROUP_CONFIG);
        setLatest(null);
      },
    }),
  );
  // What the readouts and the narration describe, refreshed with every report.
  const shown = latest ?? run.frames.current;

  useSimCanvas(canvasRef, {
    tickMs: GROUP_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateGroupVisuals(visuals.current, current, frameMs);
      drawGroupScene({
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

  /** Does something to the team, and lets the buttons know at once that it is busy. */
  function act(what: 'start' | 'stop' | 'crash' | 'freeze') {
    run.model[what]();
    // On phones the scene is off screen and asleep while the panel is in use,
    // so the buttons can't wait for the next report.
    setLatest(run.frames.current);
  }

  const { calm, running } = shown;
  const lastOne = running < 2;

  return (
    <SandboxFrame
      label="Kafka delivery sandbox"
      controls={run.controls}
      accent="messaging"
      aspect={GROUP_SCENE_WIDTH / GROUP_SCENE_HEIGHT}
      narration={describeGroup(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5" role="group" aria-labelledby={teamLabelId}>
            <p id={teamLabelId} className="text-sm font-medium text-ink">
              Do something to a consumer
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={!calm || lastOne} onClick={() => act('crash')}>
                Crash one
              </Button>
              <Button size="sm" disabled={!calm || lastOne} onClick={() => act('freeze')}>
                Freeze one
              </Button>
              <Button
                size="sm"
                disabled={!calm || running >= CONSUMER_SLOTS}
                onClick={() => act('start')}
              >
                Start one
              </Button>
              <Button size="sm" disabled={!calm || lastOne} onClick={() => act('stop')}>
                Stop one
              </Button>
            </div>
            <p className="text-sm text-mist">
              One thing at a time. A crash waits for the worst moment. A frozen one wakes up after{' '}
              {FREEZE_MS / 1000} s. Stopping lets it finish and save.
            </p>
          </div>
          <ChoiceGroup
            label="When a consumer saves its place"
            choices={SAVE_CHOICES}
            value={settings.saveWhen}
            onChange={(saveWhen) => {
              run.model.setSaveWhen(saveWhen);
              change({ saveWhen });
            }}
            accent="messaging"
          />
          <Slider
            label="Save every"
            value={settings.saveEvery}
            min={1}
            max={MAX_SAVE_EVERY}
            onChange={(saveEvery) => {
              run.model.setSaveEvery(saveEvery);
              change({ saveEvery });
            }}
            format={(value) => (value === 1 ? 'message' : `${value} messages`)}
            accent="messaging"
          />
          <Toggle
            label="Check the list of charges first"
            checked={settings.checkFirst}
            onChange={(checkFirst) => {
              run.model.setCheckFirst(checkFirst);
              change({ checkFirst });
            }}
            accent="storage"
          />
          <ChoiceGroup
            label="When partitions are handed out again"
            choices={HANDOVER_CHOICES}
            value={settings.handoverStyle}
            onChange={(handoverStyle) => {
              run.model.setHandoverStyle(handoverStyle);
              change({ handoverStyle });
            }}
            accent="messaging"
          />
          <Slider
            label="Give up on a silent one after"
            value={settings.timeoutMs / 1000}
            min={TIMEOUT_RANGE_MS[0] / 1000}
            max={TIMEOUT_RANGE_MS[1] / 1000}
            step={TIMEOUT_STEP_S}
            onChange={(seconds) => {
              run.model.setTimeoutMs(seconds * 1000);
              change({ timeoutMs: seconds * 1000 });
            }}
            format={(value) => `${value} s`}
            accent="caching"
          />
          <Slider
            label="Payments"
            value={settings.messagesPerSecond}
            min={0}
            max={MAX_GROUP_TRAFFIC}
            onChange={(messagesPerSecond) => {
              run.model.setTraffic(messagesPerSecond);
              change({ messagesPerSecond });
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
            label="Waiting"
            value={shown.waiting}
            format={(value) => String(Math.round(value))}
            tone="text-caching"
          />
          <StatTile
            size="sm"
            label="Paid twice"
            value={shown.chargedTwice}
            format={(value) => String(Math.round(value))}
            tone={shown.chargedTwice > 0 ? 'text-consensus' : 'text-storage'}
          />
          <StatTile
            size="sm"
            label="Missed"
            value={shown.missed}
            format={(value) => String(Math.round(value))}
            tone={shown.missed > 0 ? 'text-consensus' : 'text-storage'}
          />
        </dl>
      }
    />
  );
}
