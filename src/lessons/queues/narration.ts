/**
 * Plain-language description of the queue sandbox, read out politely to
 * screen readers as the system changes.
 */
import { isHeldBack } from '../../render/scenes/queueScene';
import type { QueuePolicy, QueueSnapshot } from '../../sim/models/workQueue';
import { plural } from '../../ui/words';
import type { QueueReport } from './tracker';

/** What the queue does with too much work, as the end of a sentence. */
const POLICY_PHRASES: Record<QueuePolicy, string> = {
  keep: 'keeps everything',
  drop: 'drops messages when full',
  block: 'pauses the producer when full',
};

/** Two or three sentences: the setup, how the line is doing, and what it is costing. */
export function describeQueue(snapshot: QueueSnapshot, report: QueueReport): string {
  const { traffic, consumers, drainRate, policy, restartInMs } = snapshot;
  const pool = plural(consumers, 'consumer');
  const setup = `A producer sends ${plural(traffic, 'message')} a second; ${pool} can finish ${drainRate} a second. The queue ${POLICY_PHRASES[policy]}.`;
  if (restartInMs > 0) {
    return `${setup} The queue ran out of memory, lost everything in line and is restarting.`;
  }
  // One steady sentence: whether the queue is exactly full flips with every message.
  const state = ` ${snapshot.waiting} waiting right now.`;
  const wait =
    report.longestWaitMs >= 1000
      ? ` The longest recent wait was ${(report.longestWaitMs / 1000).toFixed(1)} seconds.`
      : '';
  const losing = report.losing ? ' Messages are being lost.' : '';
  const paused = isHeldBack(snapshot) ? ' The producer is paused until there is room.' : '';
  return setup + state + wait + losing + paused;
}
