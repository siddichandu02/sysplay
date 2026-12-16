/**
 * React binding for the sim's time controls. The controls live outside React
 * (the render loop reads them every frame); this hook re-renders a component
 * when play/pause or speed change, so buttons always show the real state.
 */
import { useSyncExternalStore } from 'react';
import type { TimeControls, TimeState } from '../sim/timeControls';

/** Current play/pause and speed of `controls`, kept in sync. */
export function useTimeState(controls: TimeControls): TimeState {
  return useSyncExternalStore(controls.subscribe, controls.getState, controls.getState);
}
