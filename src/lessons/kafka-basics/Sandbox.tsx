/**
 * Sandbox for the Kafka lesson. Orders write what happens to them into a
 * topic, and the shipping team handles it. The learner decides where
 * messages go, adds partitions and consumers, sends the team back to read
 * something again, and brings in a second team with its own bookmarks.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import {
  createTopicVisuals,
  drawTopicScene,
  TOPIC_SCENE_HEIGHT,
  TOPIC_SCENE_WIDTH,
  updateTopicVisuals,
} from '../../render/scenes/topicScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createKafkaTopic,
  DEFAULT_TOPIC_CONFIG,
  MAX_CONSUMERS,
  MAX_PARTITIONS,
  MAX_TOPIC_TRAFFIC,
  MIX_UP_WINDOW,
  REWIND,
  TOPIC_TICK_MS,
  type KafkaTopic,
  type Routing,
  type StartFrom,
  type TopicSnapshot,
} from '../../sim/models/kafkaTopic';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { plural } from '../../ui/words';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { TopicMetrics } from './challenges';
import { describeTopic } from './narration';
import { createTopicTracker } from './tracker';

const ROUTING_CHOICES: readonly Choice<Routing>[] = [
  { value: 'any', label: 'Any partition', description: 'Wherever, so the load is spread.' },
  {
    value: 'key',
    label: 'By order number',
    description: 'The number is the key. Same key, same partition.',
  },
];

/** The second team: not there, or where its bookmarks started. */
type ReportsChoice = 'off' | StartFrom;

const REPORTS_CHOICES: readonly Choice<ReportsChoice>[] = [
  { value: 'off', label: 'Not there', description: 'Only shipping reads the topic.' },
  { value: 'newest', label: 'Start at the end', description: 'Read what comes in from now on.' },
  { value: 'first', label: 'Start at the beginning', description: 'Read everything ever sent.' },
];

/** The knobs, as the panel shows them. Reset puts them all back. */
interface Settings {
  routing: Routing;
  consumers: number;
  messagesPerSecond: number;
  reports: ReportsChoice;
}

const DEFAULT_SETTINGS: Settings = {
  routing: DEFAULT_TOPIC_CONFIG.routing,
  consumers: DEFAULT_TOPIC_CONFIG.consumers,
  messagesPerSecond: DEFAULT_TOPIC_CONFIG.messagesPerSecond,
  reports: 'off',
};

/** The Kafka lesson's sandbox. */
export default function KafkaSandbox({ report }: SandboxProps<TopicMetrics>) {
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createTopicVisuals());
  const [tracker] = useState(createTopicTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [latest, setLatest] = useState<TopicSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<KafkaTopic, TopicSnapshot>(createKafkaTopic(), {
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
    tickMs: TOPIC_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateTopicVisuals(visuals.current, current, frameMs);
      drawTopicScene({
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

  function addPartition() {
    run.model.addPartition();
    // On phones the scene is off screen and asleep while the panel is in use,
    // so the button can't wait for the next report to know it was the last one.
    setLatest(run.frames.current);
  }

  return (
    <SandboxFrame
      label="Kafka sandbox"
      controls={run.controls}
      accent="messaging"
      aspect={TOPIC_SCENE_WIDTH / TOPIC_SCENE_HEIGHT}
      narration={describeTopic(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <ChoiceGroup
            label="Where a message goes"
            choices={ROUTING_CHOICES}
            value={settings.routing}
            onChange={(routing) => {
              run.model.setRouting(routing);
              change({ routing });
            }}
            accent="messaging"
          />
          <Slider
            label="Messages"
            value={settings.messagesPerSecond}
            min={0}
            max={MAX_TOPIC_TRAFFIC}
            onChange={(messagesPerSecond) => {
              run.model.setTraffic(messagesPerSecond);
              change({ messagesPerSecond });
            }}
            format={(value) => `${value} per second`}
            accent="networking"
          />
          <Slider
            label="Shipping team"
            value={settings.consumers}
            min={1}
            max={MAX_CONSUMERS}
            onChange={(consumers) => {
              run.model.setConsumers(consumers);
              change({ consumers });
            }}
            format={(value) => plural(value, 'consumer')}
            accent="messaging"
          />
          <div className="grid gap-2.5">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={shown.partitions.length >= MAX_PARTITIONS}
                onClick={addPartition}
              >
                Add a partition
              </Button>
              <Button size="sm" onClick={() => run.model.rewind()}>
                Read the last {REWIND} again
              </Button>
            </div>
            <p className="text-sm text-mist">
              Kafka can add partitions but never take one away. Reset to start over.
            </p>
          </div>
          <ChoiceGroup
            label="A second team, reports"
            choices={REPORTS_CHOICES}
            value={settings.reports}
            onChange={(reports) => {
              if (reports === 'off') run.model.stopReports();
              else run.model.startReports(reports);
              change({ reports });
            }}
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
            label="Handled"
            value={shown.handledPerSecond}
            format={(value) => `${value.toFixed(1)}/s`}
            tone="text-messaging"
          />
          <StatTile
            size="sm"
            label="Wrong order"
            value={shown.recentMixUps}
            format={(value) => `${Math.round(value)} of ${MIX_UP_WINDOW}`}
            tone="text-consensus"
          />
        </dl>
      }
    />
  );
}
