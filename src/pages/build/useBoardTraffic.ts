/**
 * The running traffic behind the design board. The simulation lives outside
 * React and follows every edit of the design without starting over. The page
 * reads it in two ways: the canvas and the liquid in the components follow it
 * every frame, and text gets a fresh snapshot a few times a second, so a
 * number that moves never re-renders the whole board.
 */
import { motionValue, type MotionValue } from 'framer-motion';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { easeToward } from '../../render/geometry';
import { createSimRun, type SimRun } from '../../render/simRun';
import type { Design } from '../../sim/design';
import {
  createDesignTraffic,
  type DesignTraffic,
  type DesignTrafficConfig,
  type PartTraffic,
  type TrafficSnapshot,
} from '../../sim/models/designTraffic';

/** Gap between two snapshots for the text, in real ms. */
const REPORT_EVERY_MS = 250;
/** How calmly the liquid follows the load. */
const LEVEL_EASE_MS = 320;

/** Traffic as the page sees it. */
export interface BoardTraffic {
  readonly run: SimRun<DesignTraffic, TrafficSnapshot>;
  /** How full a component looks right now, from 0 to 1. */
  levelOf(id: string): MotionValue<number>;
  /** Called by the canvas every frame: moves the liquid and passes on news. */
  onFrame(frameMs: number): void;
  /** The snapshot text is written from. */
  latest(): TrafficSnapshot;
  subscribe(listener: () => void): () => void;
  /** Calls `listener` after every tick, for things that go by the simulation's clock. */
  onTick(listener: (snapshot: TrafficSnapshot) => void): () => void;
}

/** What the liquid shows: work for most components, the line of jobs for a queue. */
function fillOf(part: PartTraffic | undefined): number {
  if (!part || part.down) return 0;
  return part.kind === 'queue' ? part.lineFill : Math.min(1, part.load);
}

/** How much traffic there is to begin with. */
export type TrafficSettings = Partial<Pick<DesignTrafficConfig, 'traffic' | 'readShare'>>;

/** Starts traffic through `design`. */
export function createBoardTraffic(design: Design, settings: TrafficSettings = {}): BoardTraffic {
  const tickListeners = new Set<(snapshot: TrafficSnapshot) => void>();
  const run = createSimRun<DesignTraffic, TrafficSnapshot>(createDesignTraffic(design, settings), {
    onTick: (snapshot) => tickListeners.forEach((listener) => listener(snapshot)),
  });
  const levels = new Map<string, MotionValue<number>>();
  const listeners = new Set<() => void>();
  let reported = run.frames.current;
  let sinceReportMs = 0;

  const report = () => {
    sinceReportMs = 0;
    if (reported === run.frames.current) return;
    reported = run.frames.current;
    listeners.forEach((listener) => listener());
  };
  // An answer to something the learner did must not wait, not even while paused.
  run.model.sim.onInput(report);

  return {
    run,
    levelOf(id) {
      let level = levels.get(id);
      if (!level) {
        level = motionValue(0);
        levels.set(id, level);
      }
      return level;
    },
    onFrame(frameMs) {
      const { parts } = run.frames.current;
      for (const [id, level] of levels) {
        level.set(easeToward(level.get(), fillOf(parts.get(id)), frameMs, LEVEL_EASE_MS));
      }
      sinceReportMs += frameMs;
      if (sinceReportMs >= REPORT_EVERY_MS) report();
    },
    latest: () => reported,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onTick(listener) {
      tickListeners.add(listener);
      return () => tickListeners.delete(listener);
    },
  };
}

/** Traffic that keeps running through `design` while it is being edited. */
export function useBoardTraffic(design: Design, settings?: TrafficSettings): BoardTraffic {
  const [traffic] = useState(() => createBoardTraffic(design, settings));
  useEffect(() => traffic.run.model.setDesign(design), [traffic, design]);
  return traffic;
}

/**
 * Something worked out from the latest snapshot. The component only renders
 * again when it changes, so `select` should return a string, a number or a
 * part of the snapshot itself.
 */
export function useTrafficValue<T>(
  traffic: BoardTraffic,
  select: (snapshot: TrafficSnapshot) => T,
): T {
  const read = () => select(traffic.latest());
  return useSyncExternalStore(traffic.subscribe, read, read);
}
