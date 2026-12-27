/**
 * Plain-language description of the Kafka delivery sandbox, read out
 * politely to screen readers as things change.
 */
import type { GroupSnapshot } from '../../sim/models/consumerGroup';
import { plural } from '../../ui/words';

/** A few short sentences: who is reading, what is going on, and what went wrong so far. */
export function describeGroup(snapshot: GroupSnapshot): string {
  const { phase, partitions, consumers, running, timeoutMs, chargedTwice, missed } = snapshot;
  const parts = [`${plural(running, 'consumer')} reading ${partitions.length} partitions.`];
  if (phase === 'silent') {
    const silent = consumers.find(({ silence, member }) => silence > 0 && member);
    if (silent) {
      const what = silent.state === 'down' ? 'has crashed' : 'is frozen';
      parts.push(
        `Consumer ${silent.id + 1} ${what}. The group waits ${plural(timeoutMs / 1000, 'second')} before it gives up on it.`,
      );
    }
  } else if (phase === 'handover') {
    const stopped = partitions.filter(({ paused }) => paused).length;
    parts.push(
      `Partitions are being handed out again; ${stopped === 1 ? 'one stands' : `${stopped} stand`} still.`,
    );
  }
  parts.push(
    chargedTwice + missed === 0
      ? 'So far every payment was charged exactly once.'
      : `${plural(chargedTwice, 'payment')} charged twice, ${missed} missed.`,
  );
  return parts.join(' ');
}
