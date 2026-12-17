/**
 * Metrics and challenges for the caching lesson. Each challenge is won by
 * one idea: an eviction policy that resists a one-off scan, a cache that
 * lets go of old favourites when popularity moves, and request coalescing to
 * stop a stampede.
 *
 * Each one checks the mechanism the learner can see in the cache tray (scan
 * keys taking slots, old favourites lingering, the same key fetched twice)
 * rather than a noisy average, so it passes or fails for the right reason
 * whatever the timing. The thresholds were swept across many seeds (see the
 * tests next to this file).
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
  /** Scan keys in the cache right now. */
  readonly scanSlots: number;
  /** The most slots scan keys have held at once since the latest scan started. */
  readonly scanPeakSlots: number;
  /** False if the cache was resized during the latest scan. */
  readonly scanSameSize: boolean;
  /** Cache size when the latest scan started. */
  readonly scanCapacity: number;

  /** True once the learner has shifted what's popular. */
  readonly shifted: boolean;
  /** Popular keys that were cached when popularity shifted. */
  readonly favouritesAtShift: number;
  /** How many of those are still cached. */
  readonly favouritesLeft: number;

  /** True once the learner has restarted the cache. */
  readonly restarted: boolean;
  /** Hit rate just before the restart: was there a warm cache to lose? */
  readonly restartHitRate: number;
  readonly secondsSinceRestart: number;
  readonly dropsSinceRestart: number;
  /** Database reads for a key already being fetched, since the restart. */
  readonly duplicatesSinceRestart: number;
  /** Lowest traffic setting since the restart. */
  readonly restartMinTraffic: number;
}

/** Cache size the scan challenge is played at: the default. */
export const SCAN_CAPACITY = 8;
/** Most slots scan keys may take before the scan counts as having flushed the cache. */
export const SCAN_MAX_SLOTS = 3;
/** Old favourites allowed to linger, and how many must be cached at the shift to count. */
export const TREND_MAX_LEFT = 2;
const TREND_MIN_FAVOURITES = 4;
/** Traffic, warm-up and quiet time the stampede challenge needs. */
export const STAMPEDE_TRAFFIC = 20;
const STAMPEDE_WARM_HIT_RATE = 0.6;
const STAMPEDE_HOLD_SECONDS = 8;

const waiting = (note: string): ChallengeStatus => ({ progress: 0, done: false, note });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Keep the hot keys while a batch job reads a run of keys nobody will ask for again. */
export const surviveAScan: Challenge<CachingMetrics> = {
  id: 'survive-a-scan',
  title: 'Survive a batch scan',
  goal: `With ${SCAN_CAPACITY} slots, run a batch scan without its keys ever taking more than ${SCAN_MAX_SLOTS} of them.`,
  check(m) {
    if (m.scanPhase === 'none') {
      if (m.capacity !== SCAN_CAPACITY) {
        return waiting(`Set the cache size to ${SCAN_CAPACITY} keys, then run a scan.`);
      }
      return waiting('Run a batch scan when you are ready.');
    }
    if (m.scanCapacity !== SCAN_CAPACITY || !m.scanSameSize) {
      return waiting(`Keep the cache at ${SCAN_CAPACITY} keys for the whole scan, and scan again.`);
    }
    if (m.scanPeakSlots > SCAN_MAX_SLOTS) {
      return {
        progress: 0,
        done: false,
        note: `Scan keys took ${m.scanPeakSlots} of ${SCAN_CAPACITY} slots, pushing popular keys out. Try another policy and scan again.`,
      };
    }
    if (m.scanPhase === 'over') {
      return { progress: 1, done: true, note: 'The scan came and went. Your hot keys stayed put.' };
    }
    return {
      progress: m.scanProgress,
      done: false,
      note: `Scan running. Its keys hold ${plural(m.scanSlots, 'slot')} right now.`,
    };
  },
};

/** Popularity moves on; the cache has to let go of yesterday's favourites. */
export const followTheTrend: Challenge<CachingMetrics> = {
  id: 'follow-the-trend',
  title: 'Follow the trend',
  goal: `Let the cache warm up, shift what is popular, then get the old favourites down to ${TREND_MAX_LEFT} or fewer.`,
  check(m) {
    if (!m.shifted) return waiting('Shift what is popular once the cache has warmed up.');
    if (m.favouritesAtShift < TREND_MIN_FAVOURITES) {
      return waiting('The cache was still cold. Give it a few seconds, then shift again.');
    }
    const cleared = m.favouritesAtShift - m.favouritesLeft;
    const needed = m.favouritesAtShift - TREND_MAX_LEFT;
    if (m.favouritesLeft <= TREND_MAX_LEFT) {
      return {
        progress: 1,
        done: true,
        note: 'The old favourites are gone. Room for the new ones.',
      };
    }
    return {
      progress: cleared / needed,
      done: false,
      note: `${plural(m.favouritesLeft, 'old favourite')} still cached at ${Math.round(m.hitRate * 100)}% hit rate.`,
    };
  },
};

/** A warm cache lost under heavy traffic: every miss for a hot key hits the database at once. */
export const stopTheStampede: Challenge<CachingMetrics> = {
  id: 'stop-the-stampede',
  title: 'Stop the stampede',
  goal: `At ${STAMPEDE_TRAFFIC} requests/s, restart a warm cache, then go ${STAMPEDE_HOLD_SECONDS} seconds without a drop or a key fetched twice at once.`,
  check(m) {
    if (!m.restarted) {
      if (m.traffic < STAMPEDE_TRAFFIC) {
        return waiting(
          `Turn traffic up to ${STAMPEDE_TRAFFIC} requests/s, then restart the cache.`,
        );
      }
      return waiting('Restart the cache when you are ready.');
    }
    if (m.restartMinTraffic < STAMPEDE_TRAFFIC) {
      return waiting(`Keep traffic at ${STAMPEDE_TRAFFIC} requests/s and restart again.`);
    }
    if (m.restartHitRate < STAMPEDE_WARM_HIT_RATE) {
      return waiting('The cache was still cold. Let it warm up, then restart it again.');
    }
    if (m.duplicatesSinceRestart > 0) {
      return {
        progress: 0,
        done: false,
        note: `The database fetched keys it was already fetching, ${plural(m.duplicatesSinceRestart, 'time')}.`,
      };
    }
    if (m.dropsSinceRestart > 0) {
      return {
        progress: 0,
        done: false,
        note: `${plural(m.dropsSinceRestart, 'request')} dropped after the restart.`,
      };
    }
    const whole = Math.min(Math.floor(m.secondsSinceRestart), STAMPEDE_HOLD_SECONDS);
    if (whole >= STAMPEDE_HOLD_SECONDS) {
      return { progress: 1, done: true, note: 'Cold cache, heavy traffic, nothing wasted.' };
    }
    return {
      progress: whole / STAMPEDE_HOLD_SECONDS,
      done: false,
      note:
        whole === 0
          ? 'Cache restarted. Watch the database.'
          : `${whole} s, every key fetched once.`,
    };
  },
};
