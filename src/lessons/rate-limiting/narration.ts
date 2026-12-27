/**
 * Plain-language description of the rate limiter sandbox, read out politely
 * to screen readers as the system changes.
 */
import { ALGORITHM_LABELS, caption } from '../../render/scenes/limiterScene';
import type { LimiterSnapshot } from '../../sim/models/rateLimiter';
import { plural } from '../../ui/words';
import type { LimiterReport } from './tracker';

/** Two or three sentences: the setup, what the limiter is doing, and anything going wrong. */
export function describeLimiter(snapshot: LimiterSnapshot, report: LimiterReport): string {
  const { limit, traffic, algorithm } = snapshot;
  const spikes = snapshot.spiky ? ' with spikes' : '';
  const setup = `A ${ALGORITHM_LABELS[algorithm]} limiter allows ${plural(limit, 'request')} a second; clients send ${traffic} a second${spikes}.`;
  const state = ` Right now: ${caption(snapshot)}.`;
  const turned =
    report.rejectedShare > 0
      ? ` ${Math.round(report.rejectedShare * 100)}% of recent requests were turned away.`
      : '';
  const over =
    report.busiest > limit ? ` In one second ${report.busiest} got through, over the limit.` : '';
  const drops = report.dropping ? ' The server is overflowing and dropping requests.' : '';
  return setup + state + turned + over + drops;
}
