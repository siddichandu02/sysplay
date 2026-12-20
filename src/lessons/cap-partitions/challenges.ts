/**
 * Metrics and challenges for the CAP lesson. Each is won by one way of living
 * with a cut: answer everybody, agree on shares beforehand, or wait it out.
 *
 * All of them count customers, not just seconds, so slow traffic can't win
 * them by luck. The tests next to this file play every challenge on the real
 * model, with the right idea and with the tempting wrong ones.
 */
import type { TicketSnapshot } from '../../sim/models/ticketOffices';
import type { Challenge, ChallengeStatus } from '../types';

/** What the sandbox reports a few times a second. */
export type TicketMetrics = Pick<TicketSnapshot, 'phase' | 'rule' | 'record'>;

/** Tickets to sell in one cut when everybody has to get one. */
export const SOLD_TO_ALL = 16;
/** Tickets to sell in one cut when none may be sold twice. */
export const SOLD_ONCE = 14;
/** How long a cut has to be sat out, and how many customers have to be waiting. */
export const SIT_OUT_MS = 5000;
export const SIT_OUT_CUSTOMERS = 3;

const status = (progress: number, note: string): ChallengeStatus => ({
  progress,
  done: false,
  note,
});

const customers = (count: number) => `${count} ${count === 1 ? 'customer' : 'customers'}`;
const seats = (count: number) => `${count} ${count === 1 ? 'seat' : 'seats'}`;

/** Availability: everybody gets an answer, and some of the answers are wrong. */
export const neverSayNo: Challenge<TicketMetrics> = {
  id: 'never-say-no',
  title: 'Never say no',
  goal: `Sell ${SOLD_TO_ALL} tickets during one cut and send nobody home. Then reconnect and see what it cost.`,
  check({ phase, record }) {
    if (!record) return status(0, 'Choose what the offices should do, then cut the line.');
    const { soldAlone, refused, twice } = record;
    const enough = soldAlone >= SOLD_TO_ALL;
    if (phase !== 'cut') {
      if (refused > 0 || !enough) return status(0, 'Cut the line when you’re ready to try again.');
      if (phase === 'merging') return status(0.95, 'Comparing the plans.');
      return {
        progress: 1,
        done: true,
        note:
          twice > 0
            ? `Nobody heard a no. The price: ${seats(twice)} sold twice, with an apology for each.`
            : 'Nobody heard a no. And you were lucky, no seat was sold twice.',
      };
    }
    if (refused > 0) {
      return status(0, `${customers(refused)} sent home. Reconnect and try another rule.`);
    }
    if (enough) return status(0.9, 'Everybody got a ticket. Now reconnect.');
    return status((0.85 * soldAlone) / SOLD_TO_ALL, `${soldAlone} of ${SOLD_TO_ALL} sold.`);
  },
};

/** The way in between: who may decide about what is settled before the cut. */
export const openAndRight: Challenge<TicketMetrics> = {
  id: 'open-and-right',
  title: 'Open and right',
  goal: `Sell ${SOLD_ONCE} tickets during one cut without selling a single seat twice. You may send some customers home.`,
  check({ phase, rule, record }) {
    if (!record) {
      return status(0, 'One office can’t see what the other one sells. How can both be safe?');
    }
    const { soldAlone, refused, twice } = record;
    if (twice > 0) {
      return status(
        0,
        phase === 'cut'
          ? `${seats(twice)} sold twice. Reconnect and try another rule.`
          : 'Some seats were sold twice. Cut the line again when you’re ready.',
      );
    }
    if (soldAlone >= SOLD_ONCE) {
      return {
        progress: 1,
        done: true,
        note: `${soldAlone} sold, none twice. The price: ${customers(refused)} sent home.`,
      };
    }
    if (phase !== 'cut') return status(0, 'Cut the line when you’re ready to try again.');
    if (rule === 'refuse') return status(0, 'Nothing is wrong, but nothing is sold either.');
    return status((0.9 * soldAlone) / SOLD_ONCE, `${soldAlone} of ${SOLD_ONCE} sold, none twice.`);
  },
};

/** A cut only forces a choice on those who can't wait. */
export const sitItOut: Challenge<TicketMetrics> = {
  id: 'sit-it-out',
  title: 'Sit it out',
  goal: `Cut the line for at least ${SIT_OUT_MS / 1000} s, with ${SIT_OUT_CUSTOMERS} customers waiting. Reconnect before any office has to decide alone.`,
  check({ phase, record }) {
    if (!record) return status(0, 'When does an office stop waiting for an answer?');
    const { asked, soldAlone, refused, lengthMs } = record;
    if (soldAlone + refused > 0) {
      return status(
        0,
        phase === 'cut'
          ? 'An office ran out of patience and decided alone. Reconnect first.'
          : 'An office decided alone last time. Change something, then cut the line again.',
      );
    }
    const ready = lengthMs >= SIT_OUT_MS && asked >= SIT_OUT_CUSTOMERS;
    if (phase === 'cut') {
      if (ready) return status(0.9, 'Long enough. Reconnect before their patience is over!');
      const part = Math.min(lengthMs / SIT_OUT_MS, asked / SIT_OUT_CUSTOMERS, 1);
      return status(0.8 * part, `${customers(asked)} waiting. Hold on.`);
    }
    if (!ready) return status(0, 'That was too short. Cut the line again.');
    return {
      progress: 1,
      done: true,
      note: 'They waited a bit longer, and that was all. Nobody had to choose.',
    };
  },
};
