/**
 * Metrics and challenges for the distributed transactions lesson. The first
 * one only a saga can win, the second one only two-phase commit, and the third
 * one takes a saga whose risky step comes first.
 *
 * They count trips and read what a crash did to the walk-ins, so luck and slow
 * traffic can't win them. The tests next to this file play every challenge on
 * the real model, with the right idea and with the tempting wrong ones.
 */
import type { FinishedTrip, TripSnapshot } from '../../sim/models/tripBooking';
import type { Challenge, ChallengeStatus } from '../types';

/** What the sandbox reports a few times a second. */
export type TripMetrics = Pick<TripSnapshot, 'plan' | 'desk' | 'half' | 'outage' | 'finished'>;

/** How long the desk has to be gone, and how long a walk-in may wait meanwhile. */
export const OUTAGE_MS = 10_000;
export const WAIT_LIMIT_MS = 2000;
/** Trips in a row for the other two, and how many of them must find no car. */
export const TRIPS_IN_A_ROW = 6;
export const WITHOUT_CAR = 2;

const status = (progress: number, note: string): ChallengeStatus => ({
  progress,
  done: false,
  note,
});

const trips = (count: number) => `${count} ${count === 1 ? 'trip' : 'trips'}`;

/** The latest finished trips that all meet a condition, oldest first. */
function streakOf(finished: readonly FinishedTrip[], good: (trip: FinishedTrip) => boolean) {
  const recent = finished.slice(-TRIPS_IN_A_ROW);
  const sinceBroken = [...recent].reverse().findIndex((trip) => !good(trip));
  return sinceBroken === -1 ? recent : recent.slice(recent.length - sinceBroken);
}

const withoutCar = (streak: readonly FinishedTrip[]) => streak.filter(({ noCar }) => noCar).length;

/** Progress of a streak that also needs some trips without a car. */
const streakProgress = (streak: readonly FinishedTrip[]) =>
  (0.6 * streak.length) / TRIPS_IN_A_ROW +
  (0.35 * Math.min(withoutCar(streak), WITHOUT_CAR)) / WITHOUT_CAR;

const isComplete = (streak: readonly FinishedTrip[]) =>
  streak.length >= TRIPS_IN_A_ROW && withoutCar(streak) >= WITHOUT_CAR;

/** Locks tie everybody to the desk. Without them, its crash is its own problem. */
export const nobodyWaits: Challenge<TripMetrics> = {
  id: 'nobody-waits',
  title: 'Not their problem',
  goal: `Crash the desk and leave it down for ${OUTAGE_MS / 1000} s. No walk-in may wait longer than ${WAIT_LIMIT_MS / 1000} s meanwhile.`,
  check({ desk, half, outage }) {
    if (desk === 'crashing') return status(0.05, 'The crash waits for the worst moment.');
    if (!outage) return status(0, 'What makes walk-ins wait for a desk they never talk to?');
    const { lengthMs, longestWaitMs } = outage;
    if (longestWaitMs > WAIT_LIMIT_MS) {
      return status(
        0,
        desk === 'down'
          ? 'The services hold a place for the desk, and walk-ins wait. Bring it back.'
          : 'Walk-ins waited too long last time. Change something, then crash the desk again.',
      );
    }
    if (lengthMs >= OUTAGE_MS) {
      return {
        progress: 1,
        done: true,
        note: `No walk-in noticed a thing. The price: ${trips(half)} half booked until the desk is back.`,
      };
    }
    if (desk !== 'down') return status(0, 'That was too short. Crash the desk again.');
    return status(
      (0.9 * lengthMs) / OUTAGE_MS,
      `${Math.floor(lengthMs / 1000)} s without the desk, and walk-ins get through.`,
    );
  },
};

/** What locks are good for: nobody ever sees the middle. */
export const allOrNothing: Challenge<TripMetrics> = {
  id: 'all-or-nothing',
  title: 'Nothing in between',
  goal: `Finish ${TRIPS_IN_A_ROW} trips in a row without one of them ever being half booked. At least ${WITHOUT_CAR} of them must find no car.`,
  check({ plan, finished }) {
    const streak = streakOf(finished, ({ wasHalf }) => !wasHalf);
    if (isComplete(streak)) {
      return {
        progress: 1,
        done: true,
        note: 'All or nothing, every single time. The places were held until it was certain.',
      };
    }
    if (plan === 'saga') {
      return status(0, 'A saga books step by step, so there is always a half booked trip.');
    }
    if (streak.length >= WITHOUT_CAR && withoutCar(streak) === 0) {
      return status(streakProgress(streak), 'Too easy so far. Let some trips find no car.');
    }
    return status(
      streakProgress(streak),
      `${streak.length} of ${TRIPS_IN_A_ROW} in a row, ${withoutCar(streak)} without a car.`,
    );
  },
};

/** The order of a saga decides how much there is to undo. */
export const nothingToUndo: Challenge<TripMetrics> = {
  id: 'nothing-to-undo',
  title: 'Nothing to undo',
  goal: `Finish ${TRIPS_IN_A_ROW} sagas in a row without undoing a single step. At least ${WITHOUT_CAR} of them must find no car.`,
  check({ plan, finished }) {
    const streak = streakOf(finished, (trip) => trip.plan === 'saga' && trip.undone === 0);
    if (isComplete(streak)) {
      return {
        progress: 1,
        done: true,
        note: 'The risky step came first, so there was nothing to take back.',
      };
    }
    if (plan !== 'saga') return status(0, 'This one is about sagas. Switch over.');
    const latest = finished.at(-1);
    if (latest && latest.undone > 0) {
      return status(
        0,
        `No car for trip ${latest.id}, so ${latest.undone} bookings had to be undone.`,
      );
    }
    if (streak.length >= WITHOUT_CAR && withoutCar(streak) === 0) {
      return status(streakProgress(streak), 'Too easy so far. Let some trips find no car.');
    }
    return status(
      streakProgress(streak),
      `${streak.length} of ${TRIPS_IN_A_ROW} in a row, ${withoutCar(streak)} without a car.`,
    );
  },
};
