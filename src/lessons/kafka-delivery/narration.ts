/**
 * Plain-language description of the Kafka delivery sandbox, read out
 * politely to screen readers as things change.
 */
import type { GroupSnapshot } from '../../sim/models/consumerGroup';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** A few short sentences: who is reading, what is going on, and what went wrong so far. */
export function describeGroup(snapshot: GroupSnapshot): string {
  const { phase, partitions, consumers, running, timeoutMs, chargedTwice, missed } = snapshot;
  const parts = [`${plural(running, 'consumer')} reading ${partitions.length} partitions.`];
  if (phase === 'silent') {
    const silent = consumers.find(({ silence, member }) => silence > 0 && member);
    if (silent) {
      const what = silent.state === 'down' ? 'has crashed' : 'is frozen';
      parts.push(
        `Consumer ${silent.id + 1} ${what}. The group waits ${timeoutMs / 1000} seconds before it gives up on it.`,
      );
    }
  } else if (phase === 'handover') {
    const stopped = partitions.filter(({ paused }) => paused).length;
    parts.push(`Partitions are being handed out again, ${stopped} of them stand still.`);
  }
  parts.push(
    chargedTwice + missed === 0
      ? 'Every payment was charged once so far.'
      : `${plural(chargedTwice, 'payment')} charged twice, ${missed} missed.`,
  );
  return parts.join(' ');
}
