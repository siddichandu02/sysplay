/**
 * Plain-language description of the Kafka sandbox, read out politely to
 * screen readers as things change.
 */
import {
  MIX_UP_WINDOW,
  ORDER_STEPS,
  orderNumber,
  type TopicSnapshot,
} from '../../sim/models/kafkaTopic';
import { plural } from '../../ui/words';

/** More messages waiting than this counts as falling behind. */
const FALLING_BEHIND = 25;

/** A few short sentences: where messages go, who reads them, and what goes wrong. */
export function describeTopic(snapshot: TopicSnapshot): string {
  const { routing, partitions, consumers, idle, waiting, lastMixUp, streak, reports } = snapshot;
  const readers = plural(consumers.length, 'consumer');
  const parts = [
    routing === 'key'
      ? `${partitions.length} partitions. All messages of an order go to the same one.`
      : `${partitions.length} partitions. Messages go to any of them.`,
    idle > 0
      ? `The shipping team has ${readers}, and ${idle === 1 ? 'one of them has' : `${idle} of them have`} no partition to read.`
      : `The shipping team has ${readers}.`,
    waiting > FALLING_BEHIND
      ? `It is falling behind: ${waiting} messages are waiting.`
      : 'It is keeping up.',
  ];
  if (lastMixUp && streak < MIX_UP_WINDOW) {
    const { order, step, before } = lastMixUp;
    parts.push(
      `Wrong order: ${orderNumber(order)} was handled as ${ORDER_STEPS[step]} before ${ORDER_STEPS[before]}.`,
    );
  }
  if (reports) {
    parts.push(
      reports.waiting > FALLING_BEHIND
        ? 'The reports team is catching up.'
        : 'The reports team is up to date.',
    );
  }
  return parts.join(' ');
}
