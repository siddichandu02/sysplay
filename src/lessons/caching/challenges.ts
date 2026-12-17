/**
 * Metrics and challenges for the caching lesson. Each challenge is won by
 * one idea: an eviction policy that resists a one-off scan, a cache that
 * follows changing popularity, and request coalescing to stop a stampede.
 * The thresholds were tuned against the sim with its default seed (see the
 * tests next to this file), so the "wrong" setting really does fail.
 */
import type { EvictionPolicy } from '../../sim/models/cache';
import type { Challenge, ChallengeStatus } from '../types';

/** What the sandbox reports a few times a second. */
export interface CachingMetrics {
  readonly policy: EvictionPolicy;
  /** 0 when entries never expire. */
  readonly ttlMs: number;
  readonly coalesce: boolean;
  /** Requests per second from regular clients. */
  readonly traffic: number;
  readonly capacity: number;
  /** Share of regular reads answered by the cache, 0 to 1. */
  readonly hitRate: number;

  /** Where the latest batch scan is: not run, sending keys, finishing off, or over. */
  readonly scanPhase: 'none' | 'running' | 'settling' | 'over';
  /** 0 to 1 through the latest scan, including its settling time. */
  readonly scanProgress: number;
  /** Requests dropped since the latest scan started. */
  readonly scanDrops: number;
  /** Lowest traffic setting while the latest scan ran. */
  readonly scanMinTraffic: number;

  /** True once the learner has shifted what's popular. */
  readonly shifted: boolean;
  /** Seconds the hit rate has held at {@link TREND_HIT_RATE} or more since the shift settled. */
  readonly trendHoldSeconds: number;

  /** True once the learner has restarted the cache. */
  readonly restarted: boolean;
  readonly secondsSinceRestart: number;
  readonly dropsSinceRestart: number;
  /** Lowest traffic setting since the restart. */
  readonly restartMinTraffic: number;
}

/** Traffic the scan challenge needs. */
export const SCAN_MIN_TRAFFIC = 12;
/** Hit rate the trend challenge asks for, and how long, and on how many slots at most. */
export const TREND_HIT_RATE = 0.7;
const TREND_HOLD_SECONDS = 8;
const TREND_MAX_SLOTS = 8;
/** Traffic and quiet time the stampede challenge needs. */
export const STAMPEDE_MIN_TRAFFIC = 20;
const STAMPEDE_HOLD_SECONDS = 8;

const waiting = (note: string): ChallengeStatus => ({ progress: 0, done: false, note });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Keep the hot keys while a batch job reads a run of keys nobody will ask for again. */
export const surviveAScan: Challenge<CachingMetrics> = {
  id: 'survive-a-scan',
  title: 'Survive a batch scan',
  goal: `At ${SCAN_MIN_TRAFFIC} requests/s or more, run a batch scan and get through it without dropping a single request.`,
  check(m) {
    if (m.scanPhase === 'none') {
      if (m.traffic < SCAN_MIN_TRAFFIC) {
        return waiting(`Set traffic to at least ${SCAN_MIN_TRAFFIC} requests/s, then run a scan.`);
      }
      return waiting('Run a batch scan when you are ready.');
    }
    if (m.scanDrops > 0) {
      return {
        progress: 0,
        done: false,
        note: `${plural(m.scanDrops, 'request')} dropped during the scan. Try another policy and scan again.`,
      };
    }
    if (m.scanMinTraffic < SCAN_MIN_TRAFFIC) {
      return waiting(`Keep traffic at ${SCAN_MIN_TRAFFIC} requests/s or more for the whole scan.`);
    }
    if (m.scanPhase === 'over') {
      return { progress: 1, done: true, note: 'The scan came and went. Your hot keys stayed put.' };
    }
    return {
      progress: m.scanProgress,
      done: false,
      note: `Scan running at ${Math.round(m.hitRate * 100)}% hit rate. Nothing dropped yet.`,
    };
  },
};

/** Popularity moves on; the cache has to follow it. */
export const followTheTrend: Challenge<CachingMetrics> = {
  id: 'follow-the-trend',
  title: 'Follow the trend',
  goal: `With ${TREND_MAX_SLOTS} slots or fewer, shift what is popular, then hold the hit rate at ${TREND_HIT_RATE * 100}% or more for ${TREND_HOLD_SECONDS} seconds.`,
  check(m) {
    if (m.capacity > TREND_MAX_SLOTS) {
      return waiting(`Bring the cache back to ${TREND_MAX_SLOTS} slots or fewer.`);
    }
    if (!m.shifted) return waiting('Shift what is popular when you are ready.');
    const whole = Math.min(Math.floor(m.trendHoldSeconds), TREND_HOLD_SECONDS);
    if (whole >= TREND_HOLD_SECONDS) {
      return { progress: 1, done: true, note: 'The cache caught up with the new favourites.' };
    }
    if (whole === 0) {
      return {
        progress: 0,
        done: false,
        note: `Hit rate is ${Math.round(m.hitRate * 100)}%. Old favourites may be stuck in the cache.`,
      };
    }
    return {
      progress: whole / TREND_HOLD_SECONDS,
      done: false,
      note: `${whole} s at ${TREND_HIT_RATE * 100}% or better.`,
    };
  },
};

/** A cold cache under heavy traffic: every miss for a hot key hits the database at once. */
export const stopTheStampede: Challenge<CachingMetrics> = {
  id: 'stop-the-stampede',
  title: 'Stop the stampede',
  goal: `At ${STAMPEDE_MIN_TRAFFIC} requests/s, restart the cache and drop nothing for the ${STAMPEDE_HOLD_SECONDS} seconds after.`,
  check(m) {
    if (!m.restarted) {
      if (m.traffic < STAMPEDE_MIN_TRAFFIC) {
        return waiting(
          `Turn traffic up to ${STAMPEDE_MIN_TRAFFIC} requests/s, then restart the cache.`,
        );
      }
      return waiting('Restart the cache when you are ready.');
    }
    if (m.restartMinTraffic < STAMPEDE_MIN_TRAFFIC) {
      return waiting(`Keep traffic at ${STAMPEDE_MIN_TRAFFIC} requests/s and restart again.`);
    }
    if (m.dropsSinceRestart > 0) {
      return {
        progress: 0,
        done: false,
        note: `${plural(m.dropsSinceRestart, 'request')} dropped: the database got the same keys over and over.`,
      };
    }
    const whole = Math.min(Math.floor(m.secondsSinceRestart), STAMPEDE_HOLD_SECONDS);
    if (whole >= STAMPEDE_HOLD_SECONDS) {
      return { progress: 1, done: true, note: 'Cold cache, heavy traffic, nothing dropped.' };
    }
    return {
      progress: whole / STAMPEDE_HOLD_SECONDS,
      done: false,
      note: whole === 0 ? 'Cache restarted. Watch the database.' : `${whole} s without a drop.`,
    };
  },
};
