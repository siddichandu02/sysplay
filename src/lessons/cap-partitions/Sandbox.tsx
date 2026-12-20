/**
 * Sandbox for the CAP lesson. Two ticket offices sell seats in the same
 * theatre. The learner cuts the line between them and decides what they do
 * when no answer comes.
 */
import { useReducedMotion } from 'framer-motion';
import { useId, useRef, useState } from 'react';
import {
  createTicketVisuals,
  drawTicketScene,
  TICKET_SCENE_HEIGHT,
  TICKET_SCENE_WIDTH,
  updateTicketVisuals,
} from '../../render/scenes/ticketScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createTicketOffices,
  CUSTOMER_RANGE,
  DEFAULT_TICKET_CONFIG,
  PATIENCE_RANGE,
  TICKET_TICK_MS,
  type CutRule,
  type TicketOffices,
  type TicketSnapshot,
} from '../../sim/models/ticketOffices';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { TicketMetrics } from './challenges';
import { describeOffices } from './narration';
import { createTicketTracker } from './tracker';

const RULE_CHOICES: readonly Choice<CutRule>[] = [
  { value: 'refuse', label: 'Say no', description: 'Without an answer, no ticket.' },
  {
    value: 'sell',
    label: 'Sell anyway',
    description: 'Everybody gets a ticket. Sort it out later.',
  },
  {
    value: 'share',
    label: 'Sell its own half',
    description: 'West the upper half, East the lower.',
  },
];

const whole = (value: number) => String(Math.round(value));

/** The CAP lesson's sandbox. */
export default function TicketSandbox({ report }: SandboxProps<TicketMetrics>) {
  const reduceMotion = useReducedMotion();
  const lineLabelId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createTicketVisuals());
  const [tracker] = useState(createTicketTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_TICKET_CONFIG);
  const [latest, setLatest] = useState<TicketSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<TicketOffices, TicketSnapshot>(createTicketOffices(), {
      // Reset puts the system back as it started, so the controls follow it.
      onReset() {
        tracker.reset();
        setSettings(DEFAULT_TICKET_CONFIG);
        setLatest(null);
      },
    }),
  );
  // What the readouts and the narration describe, refreshed with every report.
  const shown = latest ?? run.frames.current;

  useSimCanvas(canvasRef, {
    tickMs: TICKET_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateTicketVisuals(visuals.current, current, frameMs);
      drawTicketScene({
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

  /** Changes something about the offices, and lets the panel know at once. */
  function act(change: (offices: TicketOffices) => void) {
    change(run.model);
    // On phones the scene is off screen and asleep while the panel is in use,
    // so the buttons can't wait for the next report.
    setLatest(run.frames.current);
  }

  return (
    <SandboxFrame
      label="Ticket office sandbox"
      controls={run.controls}
      accent="consensus"
      aspect={TICKET_SCENE_WIDTH / TICKET_SCENE_HEIGHT}
      narration={describeOffices(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <div className="grid gap-2.5" role="group" aria-labelledby={lineLabelId}>
            <p id={lineLabelId} className="text-sm font-medium text-ink">
              The line between the offices
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={shown.phase !== 'whole'}
                onClick={() => act((offices) => offices.cut())}
              >
                Cut the line
              </Button>
              <Button
                size="sm"
                disabled={shown.phase !== 'cut'}
                onClick={() => act((offices) => offices.reconnect())}
              >
                Reconnect
              </Button>
            </div>
          </div>
          <ChoiceGroup
            label="When no answer comes"
            choices={RULE_CHOICES}
            value={settings.rule}
            onChange={(rule) => {
              act((offices) => offices.setRule(rule));
              setSettings((before) => ({ ...before, rule }));
            }}
            accent="consensus"
          />
          <Slider
            label="Wait for an answer"
            value={settings.patienceMs / 1000}
            min={PATIENCE_RANGE[0] / 1000}
            max={PATIENCE_RANGE[1] / 1000}
            step={0.5}
            format={(seconds) => `${seconds} s`}
            onChange={(seconds) => {
              const patienceMs = seconds * 1000;
              run.model.setPatience(patienceMs);
              setSettings((before) => ({ ...before, patienceMs }));
            }}
            accent="caching"
          />
          <Slider
            label="Customers per office"
            value={settings.customersPerSecond}
            min={CUSTOMER_RANGE[0]}
            max={CUSTOMER_RANGE[1]}
            step={0.1}
            format={(perSecond) => `${perSecond.toFixed(1)} per second`}
            onChange={(customersPerSecond) => {
              run.model.setCustomersPerSecond(customersPerSecond);
              setSettings((before) => ({ ...before, customersPerSecond }));
            }}
            accent="networking"
          />
          <p className="text-sm text-mist">
            A dashed seat is sold on the other plan. You can see that, but the office can’t.
          </p>
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="Tickets sold"
            value={shown.sold}
            format={whole}
            tone="text-storage"
          />
          <StatTile
            size="sm"
            label="Sent home"
            value={shown.refused}
            format={whole}
            tone={shown.refused > 0 ? 'text-caching' : 'text-ink'}
          />
          <StatTile
            size="sm"
            label="Sold twice"
            value={shown.twice}
            format={whole}
            tone={shown.twice > 0 ? 'text-consensus' : 'text-ink'}
          />
        </dl>
      }
    />
  );
}
