/**
 * Metrics and challenges for the rate limiting lesson. Each challenge is won
 * by one idea: a sliding window (or leaky bucket) that keeps its promise
 * across a window edge, a token bucket that lets a well-behaved client
 * burst, and a leaky bucket that smooths spikes into a pace the server can
 * take.
 *
 * Each check judges what the algorithm does by construction (how many got
 * through in the busiest second, whether a burst waited, whether the server
 * overflowed), not a noisy average, so it passes or fails for the right
 * reason whatever the timing. The tests next to this file play every
 * challenge across many seeds to prove it.
 */
import type { LimiterAlgorithm } from '../../sim/models/rateLimiter';
import type { Challenge, ChallengeStatus } from '../types';

/** What the sandbox reports a few times a second. */
export interface RateLimitMetrics {
  readonly algorithm: LimiterAlgorithm;
  readonly limit: number;
  /** Token bucket size or leaky bucket line length. */
  readonly burst: number;
  readonly traffic: number;
  readonly spiky: boolean;

  /** Where the latest edge burst is: not sent, under way, or over. */
  readonly edgePhase: 'none' | 'running' | 'over';
  readonly edgeProgress: number;
  /** Most let through in any one second since the edge burst was sent. */
  readonly edgePeak: number;
  /** Limit when it was sent; null if the limit or algorithm changed since. */
  readonly edgeLimit: number | null;

  /** Requests in the latest "send a burst", 0 before any. */
  readonly burstSent: number;
  readonly burstAllowed: number;
  readonly burstRejected: number;
  readonly burstPending: number;
  /** Longest any of them waited in the limiter, in ms. */
  readonly burstMaxWaitMs: number;
  /** Limit when it was sent; null if the limit changed since. */
  readonly burstLimit: number | null;

  /** Seconds of spiky traffic on the current settings (changing any starts over). */
  readonly spikySeconds: number;
  /** Requests the server dropped in that time. */
  readonly spikyServerDrops: number;
  readonly spikyOffered: number;
  readonly spikyRejected: number;
}

/** Every challenge is played at the default limit. */
export const CHALLENGE_LIMIT = 10;
/** Requests in one "send a burst". */
export const BURST_REQUESTS = 15;
/** Seconds of spiky traffic to ride out, and the most the limiter may turn away. */
export const SPIKY_HOLD_SECONDS = 15;
export const SPIKY_MAX_REJECTED_SHARE = 0.2;
/** Spiky traffic needs a few requests before the share means anything. */
const SPIKY_MIN_OFFERED = 10;

const waiting = (note: string): ChallengeStatus => ({ progress: 0, done: false, note });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const failed = (note: string): ChallengeStatus => ({ progress: 0, done: false, note });
const setLimit = `Set the limit to ${CHALLENGE_LIMIT} a second first.`;

/** A client that knows when windows reset bursts on both sides of the edge. */
export const holdTheLine: Challenge<RateLimitMetrics> = {
  id: 'hold-the-line',
  title: 'Hold the line',
  goal: `With the limit at ${CHALLENGE_LIMIT} a second, send a burst across a window edge and never let more than ${CHALLENGE_LIMIT} through in any one second.`,
  check(m) {
    if (m.edgePhase === 'none') {
      if (m.limit !== CHALLENGE_LIMIT) return waiting(setLimit);
      return waiting('Send a burst at the window edge when you are ready.');
    }
    if (m.edgeLimit !== CHALLENGE_LIMIT) {
      return waiting(
        `Keep the limit at ${CHALLENGE_LIMIT} and the algorithm the same during the burst, then send it again.`,
      );
    }
    if (m.edgePeak > CHALLENGE_LIMIT) {
      return failed(
        `${m.edgePeak} got through in one second, over the limit of ${CHALLENGE_LIMIT}. Try another algorithm and burst again.`,
      );
    }
    if (m.edgePhase === 'over') {
      return {
        progress: 1,
        done: true,
        note: `Never more than ${CHALLENGE_LIMIT} in any second, edge or no edge.`,
      };
    }
    return {
      progress: m.edgeProgress,
      done: false,
      note: `Burst under way. Busiest second so far: ${m.edgePeak}.`,
    };
  },
};

/** A quiet client asks for a lot at once and should get it, without waiting. */
export const welcomeTheBurst: Challenge<RateLimitMetrics> = {
  id: 'welcome-the-burst',
  title: 'Welcome the burst',
  goal: `With the limit at ${CHALLENGE_LIMIT} a second, let a burst of ${BURST_REQUESTS} requests through, all of them, with none held back.`,
  check(m) {
    if (m.burstSent === 0) {
      if (m.limit !== CHALLENGE_LIMIT) return waiting(setLimit);
      return waiting('Send a burst when you are ready.');
    }
    if (m.burstLimit !== CHALLENGE_LIMIT) {
      return waiting(`Keep the limit at ${CHALLENGE_LIMIT} during the burst, then send another.`);
    }
    if (m.burstRejected > 0) {
      return failed(
        `${plural(m.burstRejected, 'request')} of the burst turned away. Find a way to let it through and send another.`,
      );
    }
    if (m.burstMaxWaitMs > 0) {
      return failed(
        `All let through, but some waited ${(m.burstMaxWaitMs / 1000).toFixed(1)} s in line. Send another without the wait.`,
      );
    }
    const decided = m.burstAllowed + m.burstRejected;
    if (m.burstPending === 0) {
      return {
        progress: 1,
        done: true,
        note: `All ${m.burstSent} straight through, and the average still holds.`,
      };
    }
    return {
      progress: decided / m.burstSent,
      done: false,
      note: `${decided} of ${m.burstSent} through so far.`,
    };
  },
};

/** Traffic arrives in spikes; the server must never see one. */
export const smoothTheSpikes: Challenge<RateLimitMetrics> = {
  id: 'smooth-the-spikes',
  title: 'Smooth the spikes',
  goal: `Turn on spiky traffic and go ${SPIKY_HOLD_SECONDS} seconds at a limit of ${CHALLENGE_LIMIT} with no request dropped by the server and at most ${Math.round(SPIKY_MAX_REJECTED_SHARE * 100)}% turned away.`,
  check(m) {
    if (m.limit !== CHALLENGE_LIMIT) return waiting(setLimit);
    if (!m.spiky) return waiting('Turn on spiky traffic when you are ready.');
    if (m.spikyServerDrops > 0) {
      return failed(
        `The server dropped ${plural(m.spikyServerDrops, 'request')}: a spike reached it all at once. Change something and the clock starts over.`,
      );
    }
    const share = m.spikyOffered > 0 ? m.spikyRejected / m.spikyOffered : 0;
    if (m.spikyOffered >= SPIKY_MIN_OFFERED && share > SPIKY_MAX_REJECTED_SHARE) {
      return failed(
        `The limiter turned away ${Math.round(share * 100)}% of requests. The server is safe, but clients aren't happy. Change something and the clock starts over.`,
      );
    }
    const whole = Math.min(Math.floor(m.spikySeconds), SPIKY_HOLD_SECONDS);
    if (whole >= SPIKY_HOLD_SECONDS) {
      return {
        progress: 1,
        done: true,
        note: 'Spikes in, a steady stream out. The server never noticed.',
      };
    }
    return {
      progress: whole / SPIKY_HOLD_SECONDS,
      done: false,
      note: whole === 0 ? 'Spikes on the way. Watch the server.' : `${whole} s with no drops.`,
    };
  },
};
