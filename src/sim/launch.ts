/**
 * Launch day: plays the phases of a scenario against a running design and
 * decides whether it got through.
 *
 * The runner sits next to the traffic model rather than inside it. It moves
 * with the simulation's own clock, one call after every tick, and acts only
 * through the inputs a learner has too (change the traffic, break something).
 * A launch starts on a freshly reset simulation, so the same design always
 * gets the same result, whatever speed it is watched at.
 */
import type { Design } from './design';
import type { DesignTraffic, TrafficSnapshot } from './models/designTraffic';
import {
  checkGoals,
  everydayTraffic,
  launchSeconds,
  type GoalId,
  type Scenario,
} from './scenarios';
import { describeTraffic, formatCount } from './trafficReport';

/** The first thing that went wrong. */
export interface LaunchFailure {
  readonly atMs: number;
  /** Index of the phase it happened in. */
  readonly phase: number;
  readonly goal: GoalId;
  /** What happened and which component is behind it. */
  readonly reason: string;
}

/** Where a launch stands. A new object after every change. */
export interface LaunchState {
  /** False once the last phase is over, or when the launch was called off. */
  readonly running: boolean;
  readonly elapsedMs: number;
  readonly totalMs: number;
  /** Index into the scenario's phases. */
  readonly phase: number;
  /** Set on the first miss. The launch plays on, so the learner can watch what happens. */
  readonly failure: LaunchFailure | null;
  readonly passed: boolean;
  /** Called off because something was changed on the way. */
  readonly stopped: boolean;
}

/** A launch under way. */
export interface Launch {
  state(): LaunchState;
  /** Call after every tick with the fresh snapshot. */
  advance(snapshot: TrafficSnapshot): void;
  /** Calls the launch off and puts everything back to a normal day. */
  stop(): void;
}

/** What went wrong, in words. */
function explain(goal: GoalId, design: Design, snapshot: TrafficSnapshot): string {
  const cause = describeTraffic(design, snapshot);
  return goal === 'speed'
    ? `The slowest answers took ${formatCount(snapshot.p99Ms)} ms. ${cause}`
    : cause;
}

/** Starts a launch. The traffic must run through `design` and have been reset just before. */
export function createLaunch(traffic: DesignTraffic, scenario: Scenario, design: Design): Launch {
  const { phases } = scenario;
  const totalMs = launchSeconds(scenario) * 1000;
  let state: LaunchState = {
    running: true,
    elapsedMs: 0,
    totalMs,
    phase: 0,
    failure: null,
    passed: false,
    stopped: false,
  };
  let phaseStartMs = 0;
  /** Components this launch broke, to be repaired at the end. */
  const broken: string[] = [];

  const finish = (end: Partial<LaunchState>) => {
    state = { ...state, ...end, running: false };
    for (const id of broken) traffic.setDown(id, false);
    traffic.setTraffic(everydayTraffic(scenario));
  };

  const enter = (index: number, snapshot: TrafficSnapshot | null) => {
    const phase = phases[index];
    if (!phase) return;
    traffic.setTraffic(phase.traffic);
    if (!phase.breaks || !snapshot) return;
    let target: { id: string; gets: number } | undefined;
    for (const part of snapshot.parts.values()) {
      if (part.kind !== phase.breaks || part.down) continue;
      if (!target || part.gets > target.gets) target = part;
    }
    if (!target) return;
    broken.push(target.id);
    traffic.setDown(target.id, true);
  };

  traffic.setReadShare(scenario.readShare);
  enter(0, null);

  return {
    state: () => state,

    advance(snapshot) {
      if (!state.running) return;
      const phase = phases[state.phase];
      const wasTouched =
        snapshot.timeMs <= state.elapsedMs ||
        snapshot.traffic !== phase?.traffic ||
        broken.some((id) => !snapshot.parts.get(id)?.down);
      if (wasTouched || !phase) {
        finish({ stopped: state.failure === null });
        return;
      }
      state = { ...state, elapsedMs: snapshot.timeMs };

      const inPhaseMs = snapshot.timeMs - phaseStartMs;
      if (!state.failure && inPhaseMs > phase.graceSeconds * 1000) {
        const missed = checkGoals(scenario, design, snapshot).find(({ met }) => !met);
        if (missed) {
          state = {
            ...state,
            failure: {
              atMs: snapshot.timeMs,
              phase: state.phase,
              goal: missed.id,
              reason: explain(missed.id, design, snapshot),
            },
          };
        }
      }
      if (inPhaseMs < phase.seconds * 1000) return;
      if (state.phase === phases.length - 1) {
        finish({ passed: state.failure === null });
        return;
      }
      phaseStartMs = snapshot.timeMs;
      state = { ...state, phase: state.phase + 1 };
      enter(state.phase, snapshot);
    },

    stop() {
      if (state.running) finish({ stopped: state.failure === null });
    },
  };
}
