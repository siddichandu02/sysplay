/**
 * Sandbox for the distributed transactions lesson. A travel desk books trips
 * with three services. The learner picks how, crashes the desk and lets cars
 * sell out.
 */
import { useReducedMotion } from 'framer-motion';
import { useId, useRef, useState } from 'react';
import {
  createTripVisuals,
  drawTripScene,
  TRIP_SCENE_HEIGHT,
  TRIP_SCENE_WIDTH,
  updateTripVisuals,
} from '../../render/scenes/tripScene';
import { createSimRun } from '../../render/simRun';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import {
  createTripBooking,
  DEFAULT_TRIP_CONFIG,
  NO_CAR_RANGE,
  TRIP_RANGE,
  TRIP_TICK_MS,
  type CarStep,
  type TripBooking,
  type TripPlan,
  type TripSnapshot,
} from '../../sim/models/tripBooking';
import { Button } from '../../ui/Button';
import { ChoiceGroup, type Choice } from '../../ui/ChoiceGroup';
import { Slider } from '../../ui/Slider';
import { StatTile } from '../../ui/StatTile';
import { SandboxFrame } from '../SandboxFrame';
import type { SandboxProps } from '../types';
import type { TripMetrics } from './challenges';
import { WAIT_LIMIT_MS } from './challenges';
import { describeDesk } from './narration';
import { createTripTracker } from './tracker';

const PLAN_CHOICES: readonly Choice<TripPlan>[] = [
  {
    value: 'commit',
    label: 'Two-phase commit',
    description: 'Ask all three. They hold a place until the desk decides.',
  },
  {
    value: 'saga',
    label: 'Saga',
    description: 'Book step by step. Undo the steps if one fails.',
  },
];

const CAR_CHOICES: readonly Choice<CarStep>[] = [
  { value: 'last', label: 'Car last', description: 'Flight, hotel, then the car.' },
  { value: 'first', label: 'Car first', description: 'The car, then flight and hotel.' },
];

const whole = (value: number) => String(Math.round(value));
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The distributed transactions lesson's sandbox. */
export default function TripSandbox({ report }: SandboxProps<TripMetrics>) {
  const reduceMotion = useReducedMotion();
  const deskLabelId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef(createTripVisuals());
  const [tracker] = useState(createTripTracker);
  const palette = usePalette();
  const [settings, setSettings] = useState(DEFAULT_TRIP_CONFIG);
  const [latest, setLatest] = useState<TripSnapshot | null>(null);
  const [run] = useState(() =>
    createSimRun<TripBooking, TripSnapshot>(createTripBooking(), {
      // Reset puts the system back as it started, so the controls follow it.
      onReset() {
        tracker.reset();
        setSettings(DEFAULT_TRIP_CONFIG);
        setLatest(null);
      },
    }),
  );
  // What the readouts and the narration describe, refreshed with every report.
  const shown = latest ?? run.frames.current;

  useSimCanvas(canvasRef, {
    tickMs: TRIP_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, width, height, alpha, frameMs }) => {
      const { previous, current } = run.frames;
      updateTripVisuals(visuals.current, current, frameMs);
      drawTripScene({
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

  /** Changes something about the desk, and lets the panel know at once. */
  function act(change: (desk: TripBooking) => void) {
    change(run.model);
    // On phones the scene is off screen and asleep while the panel is in use,
    // so the buttons can't wait for the next report.
    setLatest(run.frames.current);
  }

  return (
    <SandboxFrame
      label="Travel desk sandbox"
      controls={run.controls}
      accent="consensus"
      aspect={TRIP_SCENE_WIDTH / TRIP_SCENE_HEIGHT}
      narration={describeDesk(shown)}
      stage={<canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />}
      panel={
        <div className="grid gap-6">
          <ChoiceGroup
            label="How the desk books a trip"
            choices={PLAN_CHOICES}
            value={settings.plan}
            onChange={(plan) => {
              act((desk) => desk.setPlan(plan));
              setSettings((before) => ({ ...before, plan }));
            }}
            accent="consensus"
          />
          <div className="grid gap-2.5" role="group" aria-labelledby={deskLabelId}>
            <p id={deskLabelId} className="text-sm font-medium text-ink">
              The travel desk
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={shown.desk !== 'up'}
                onClick={() => act((desk) => desk.crash())}
              >
                Crash the desk
              </Button>
              <Button
                size="sm"
                disabled={shown.desk !== 'down'}
                onClick={() => act((desk) => desk.restart())}
              >
                Bring it back
              </Button>
            </div>
          </div>
          <Slider
            label="Trips that find no car"
            value={settings.noCarShare}
            min={NO_CAR_RANGE[0]}
            max={NO_CAR_RANGE[1]}
            step={0.1}
            format={(share) => `${Math.round(share * 100)}%`}
            onChange={(noCarShare) => {
              run.model.setNoCarShare(noCarShare);
              setSettings((before) => ({ ...before, noCarShare }));
            }}
            accent="consensus"
          />
          <ChoiceGroup
            label="Order of a saga"
            choices={CAR_CHOICES}
            value={settings.carStep}
            onChange={(carStep) => {
              act((desk) => desk.setCarStep(carStep));
              setSettings((before) => ({ ...before, carStep }));
            }}
            accent="messaging"
          />
          <Slider
            label="New trips"
            value={settings.tripsPerSecond}
            min={TRIP_RANGE[0]}
            max={TRIP_RANGE[1]}
            step={0.05}
            format={(perSecond) => `${perSecond.toFixed(2)} per second`}
            onChange={(tripsPerSecond) => {
              run.model.setTripsPerSecond(tripsPerSecond);
              setSettings((before) => ({ ...before, tripsPerSecond }));
            }}
            accent="networking"
          />
          <p className="text-sm text-mist">
            Every service takes one booking at a time. Walk-ins go there directly, without the desk.
          </p>
        </div>
      }
      readouts={
        <dl className="grid grid-cols-3 gap-3">
          <StatTile
            size="sm"
            label="Trips booked"
            value={shown.booked}
            format={whole}
            tone="text-storage"
          />
          <StatTile
            size="sm"
            label="Half booked"
            value={shown.half}
            format={whole}
            tone={shown.half > 0 ? 'text-caching' : 'text-ink'}
          />
          <StatTile
            size="sm"
            label="Walk-in wait"
            value={shown.waitMs}
            format={seconds}
            tone={shown.waitMs > WAIT_LIMIT_MS ? 'text-consensus' : 'text-ink'}
          />
        </dl>
      }
    />
  );
}
