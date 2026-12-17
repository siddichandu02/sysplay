/**
 * The mini cluster ready to draw (the home hero, the first lesson and the
 * kit page all use it). A thin layer over {@link createSimRun}.
 */
import {
  createMiniCluster,
  type MiniCluster,
  type MiniClusterConfig,
  type MiniSnapshot,
} from '../../sim/models/miniCluster';
import { createSimRun, type SimRun } from '../simRun';

/** A running mini cluster plus what the renderer needs to interpolate it. */
export type MiniClusterRun = SimRun<MiniCluster, MiniSnapshot>;

/** Creates a mini cluster run. `onReset` runs after the sim and frames are cleared. */
export function createMiniClusterRun(
  config: Partial<MiniClusterConfig> = {},
  onReset?: () => void,
): MiniClusterRun {
  return createSimRun<MiniCluster, MiniSnapshot>(createMiniCluster(config), { onReset });
}
