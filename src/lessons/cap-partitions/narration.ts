/**
 * Plain-language description of the ticket office sandbox, read out politely
 * to screen readers as things change.
 */
import type { CutRule, TicketSnapshot } from '../../sim/models/ticketOffices';

const RULE_WORDS: Record<CutRule, string> = {
  refuse: 'Both offices turn customers away.',
  sell: 'Both offices sell without asking each other.',
  share: 'Each office sells only from its own half of the seats.',
};

const seats = (count: number) => `${count} ${count === 1 ? 'seat' : 'seats'}`;

/** A few short sentences: whether the line works, what the offices do, and what it costs. */
export function describeOffices(snapshot: TicketSnapshot): string {
  const { phase, rule, differing, record } = snapshot;
  if (phase === 'whole') {
    const parts = ['The line works. The offices ask each other, and both seat plans agree.'];
    if (record && record.twice > 0) {
      parts.push(`Sold twice in the last cut: ${seats(record.twice)}.`);
    } else if (record && record.refused > 0) {
      parts.push(`Customers sent home in the last cut: ${record.refused}.`);
    }
    return parts.join(' ');
  }
  if (phase === 'merging') {
    return differing > 0
      ? `The line is back. The offices compare their plans, ${seats(differing)} to go.`
      : 'The line is back, and both seat plans agree again.';
  }
  const parts = ['The line is cut.', RULE_WORDS[rule]];
  if (differing > 0) parts.push(`The plans differ in ${seats(differing)}.`);
  if (record && record.twice > 0) parts.push(`Sold twice so far: ${record.twice}.`);
  return parts.join(' ');
}
