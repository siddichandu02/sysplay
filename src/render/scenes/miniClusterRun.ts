/**
 * A mini cluster ready to draw: the simulation, its time controls and the
 * last two snapshots the renderer blends between. The home hero and the
 * first lesson's sandbox both start from this, so stepping and resetting
 * behave the same everywhere the cluster appears.
 *
 * It lives outside React on purpose: the render loop owns it and mutates it
 * every tick, and components only hold on to it (`useState(createMiniClusterRun)`).
 */
import {
  createMiniCluster,
  type MiniCluster,
  type MiniClusterConfig,
  type MiniSnapshot,
} from '../../sim/models/miniCluster';
import { createTimeControls, type TimeControls } from '../../sim/timeControls';

/** A running mini cluster plus what the renderer needs to interpolate it. */
export interface MiniClusterRun {
  cluster: MiniCluster;
  controls: TimeControls;
  /**
   * The previous and current snapshots. Before the first tick both are the
   * starting state, so a canvas scrolled into view draws the system at once.
   */
  frames: { previous: MiniSnapshot; current: MiniSnapshot };
  /** One sim tick, keeping the previous snapshot for interpolation. */
  advance(): void;
}

/** Creates a mini cluster run. `onReset` runs after the sim and frames are cleared. */
export function createMiniClusterRun(
  config: Partial<MiniClusterConfig> = {},
  onReset?: () => void,
): MiniClusterRun {
  const cluster = createMiniCluster(config);
  const still = () => {
    const snapshot = cluster.snapshot();
    return { previous: snapshot, current: snapshot };
  };
  const run: MiniClusterRun = {
    cluster,
    frames: still(),
    advance() {
      const { current } = run.frames;
      cluster.tick();
      run.frames = { previous: current, current: cluster.snapshot() };
    },
    controls: createTimeControls({
      step: () => run.advance(),
      reset: () => {
        cluster.sim.reset();
        run.frames = still();
        onReset?.();
      },
    }),
  };
  return run;
}
