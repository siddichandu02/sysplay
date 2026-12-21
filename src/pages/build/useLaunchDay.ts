/**
 * Connects a scenario's launch (src/sim/launch.ts) to the running board. The
 * launch follows the traffic tick by tick outside React; components only hear
 * about it when something they show has changed, and the track reads the
 * exact time through `elapsedMs` every frame.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { markChallengeDone } from '../../lessons/progress';
import type { Design } from '../../sim/design';
import { createLaunch, type Launch, type LaunchState } from '../../sim/launch';
import type { TrafficSnapshot } from '../../sim/models/designTraffic';
import { SCENARIO_PROGRESS_ID, type Scenario } from '../../sim/scenarios';
import type { BoardTraffic } from './useBoardTraffic';

/** The launch of one scenario, as its page uses it. */
export interface LaunchDay {
  /** The latest launch, or null before the first one. Only as fresh as its last news. */
  state(): LaunchState | null;
  /** Exactly how far the launch is, in simulated ms. */
  elapsedMs(): number;
  /** Starts over with everything reset and launches `design`. */
  start(design: Design): void;
  /** Tells the launch what is on the board now. A different system calls it off. */
  follow(design: Design): void;
  onTick(snapshot: TrafficSnapshot): void;
  subscribe(listener: () => void): () => void;
}

/** Whether two designs are the same system. Moving a component around changes nothing. */
function sameSystem(a: Design, b: Design): boolean {
  return a === b || (a.links === b.links && a.parts.length === b.parts.length);
}

/** Creates the launch day of `scenario` on a running board. */
export function createLaunchDay(traffic: BoardTraffic, scenario: Scenario): LaunchDay {
  const listeners = new Set<() => void>();
  let launch: Launch | null = null;
  let launched: Design | null = null;
  let shown: LaunchState | null = null;

  const update = () => {
    const now = launch?.state() ?? null;
    if (
      now?.running === shown?.running &&
      now?.phase === shown?.phase &&
      now?.failure === shown?.failure
    ) {
      return;
    }
    shown = now;
    if (now?.passed) markChallengeDone(SCENARIO_PROGRESS_ID, scenario.id);
    listeners.forEach((listener) => listener());
  };

  return {
    state: () => shown,
    elapsedMs: () => launch?.state().elapsedMs ?? 0,
    start(design) {
      launch?.stop();
      const { model, controls } = traffic.run;
      // A reset also puts the speed back, but that is the learner's choice.
      const { speed } = controls.getState();
      controls.reset();
      controls.setSpeed(speed);
      launch = createLaunch(model, scenario, design);
      launched = design;
      // Always news, also when the previous launch looked the same.
      shown = null;
      update();
    },
    follow(design) {
      if (!launch || !launched || sameSystem(launched, design)) return;
      launch.stop();
      update();
    },
    onTick(snapshot) {
      if (!launch?.state().running) return;
      launch.advance(snapshot);
      update();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The launch day for the scenario on this board, kept in step with `design`. */
export function useLaunchDay(
  traffic: BoardTraffic,
  scenario: Scenario,
  design: Design,
): { day: LaunchDay; launch: LaunchState | null } {
  const [day] = useState(() => createLaunchDay(traffic, scenario));
  useEffect(() => traffic.onTick(day.onTick), [traffic, day]);
  useEffect(() => day.follow(design), [day, design]);
  return { day, launch: useSyncExternalStore(day.subscribe, day.state, day.state) };
}
