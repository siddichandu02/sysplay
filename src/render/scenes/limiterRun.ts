/**
 * The rate limiter ready to draw. It needs nothing beyond a plain
 * {@link SimRun}: the decision timeline is drawn straight from the
 * snapshot's own history, so there is no chart series to keep.
 */
import {
  createRateLimiter,
  type LimiterConfig,
  type LimiterSnapshot,
  type RateLimiter,
} from '../../sim/models/rateLimiter';
import { createSimRun, type SimRun } from '../simRun';

/** A running rate limiter. */
export type LimiterRun = SimRun<RateLimiter, LimiterSnapshot>;

/** Creates a rate limiter run. `onReset` runs after the sim and frames are cleared. */
export function createLimiterRun(
  config: Partial<LimiterConfig> = {},
  onReset?: () => void,
): LimiterRun {
  return createSimRun<RateLimiter, LimiterSnapshot>(createRateLimiter(config), { onReset });
}
