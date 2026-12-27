/**
 * Metrics and challenges for the CDN and DNS lesson. The first one takes a
 * short DNS TTL, the second a purge after the update, and the third request
 * coalescing (with copies that outlive the launch).
 *
 * Each one reads a record the model keeps of what the learner just did, so
 * they are exact: the edge breaks at the worst moment, a launch counts trips to
 * the origin, and an update remembers when anybody last saw the old version.
 * The tests next to this file play every challenge with the right idea and
 * with the tempting wrong ones.
 */
import { CITY_NAMES, type EdgeSnapshot } from '../../sim/models/edgeNetwork';
import { plural } from '../../ui/words';
import type { Challenge, ChallengeStatus } from '../types';

/** What the sandbox reports a few times a second. */
export type EdgeMetrics = Pick<
  EdgeSnapshot,
  'timeMs' | 'edges' | 'coalesce' | 'failover' | 'update' | 'launch' | 'launching'
>;

/** How soon the visitors of a broken edge must be on another one. */
export const MOVE_LIMIT_MS = 5000;
/** How long copies must live while the update goes out, and how soon everyone must have it. */
export const LONG_TTL_MS = 20_000;
export const FRESH_LIMIT_MS = 3000;
/** How long to keep watching after the limit, for answers still on their way. */
const SETTLE_MS = 1500;

const status = (progress: number, note: string): ChallengeStatus => ({
  progress,
  done: false,
  note,
});

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** A broken edge is only a problem as long as DNS still sends people there. */
export const backOnline: Challenge<EdgeMetrics> = {
  id: 'back-online',
  title: 'Somewhere else, quickly',
  goal: `Break an edge. Within ${MOVE_LIMIT_MS / 1000} s, DNS must send its visitors to another one.`,
  check({ timeMs, edges, failover }) {
    if (edges.some(({ state }) => state === 'failing')) {
      return status(0.05, 'The edge breaks right after its city asked DNS.');
    }
    if (!failover) return status(0, 'How long does a city keep the answer DNS gave it?');
    const name = CITY_NAMES[failover.edge];
    const { failedMs, movedMs } = failover;
    if (movedMs !== null) {
      const tookMs = movedMs - failedMs;
      if (tookMs <= MOVE_LIMIT_MS) {
        return {
          progress: 1,
          done: true,
          note: `Visitors were on another edge after ${seconds(tookMs)}. The price: every city asks DNS again just as often, even when nothing is broken.`,
        };
      }
      return status(
        0,
        `It took ${seconds(tookMs)}. Repair the ${name.toLowerCase()} edge, change something and break it again.`,
      );
    }
    const sinceMs = timeMs - failedMs;
    if (sinceMs > MOVE_LIMIT_MS) {
      return status(
        0,
        `${seconds(sinceMs)}, and the city still sends its visitors to a dead edge.`,
      );
    }
    return status(
      (0.9 * sinceMs) / MOVE_LIMIT_MS,
      `The ${name.toLowerCase()} edge is down. Its city still trusts its old answer.`,
    );
  },
};

/** Long copies for the origin's sake, and a purge for the update's. */
export const freshUpdate: Challenge<EdgeMetrics> = {
  id: 'fresh-update',
  title: 'Everyone gets the new one',
  goal: `With copies that live ${LONG_TTL_MS / 1000} s or longer, publish an update. Every visitor must get it within ${FRESH_LIMIT_MS / 1000} s.`,
  check({ timeMs, update }) {
    if (!update) return status(0, 'Publish an update and watch the rings around the edges.');
    const { atMs, edgeTtlMs, lastStaleMs } = update;
    if (edgeTtlMs < LONG_TTL_MS) {
      return status(
        0,
        `Copies lived only ${edgeTtlMs / 1000} s. That is easy on freshness, but hard on the origin.`,
      );
    }
    const lateMs = (lastStaleMs ?? atMs) - atMs;
    if (lateMs > FRESH_LIMIT_MS) {
      return status(
        0,
        `Visitors still got the old version ${seconds(lateMs)} later. The edges keep it until it runs out.`,
      );
    }
    const sinceMs = timeMs - atMs;
    if (sinceMs >= FRESH_LIMIT_MS + SETTLE_MS) {
      return {
        progress: 1,
        done: true,
        note:
          lastStaleMs === null
            ? 'Nobody saw the old version at all.'
            : `The last old copy went out ${seconds(lateMs)} after the update. Long copies and a fresh site.`,
      };
    }
    return status(
      (0.9 * sinceMs) / (FRESH_LIMIT_MS + SETTLE_MS),
      'The update is out. Are the edges still handing out the old one?',
    );
  },
};

/** A crowd for a file nobody has: one trip per edge is enough. */
export const calmLaunch: Challenge<EdgeMetrics> = {
  id: 'calm-launch',
  title: 'One trip per edge',
  goal: 'Launch a new file. The origin may be asked for it only once by each working edge.',
  check({ coalesce, launch, launching }) {
    if (!launch) return status(0, 'Launch a new file and count the trips to the origin.');
    const { originRequests, edgesUp } = launch;
    if (originRequests > edgesUp && coalesce) {
      return status(
        0,
        `Asked ${plural(originRequests, 'time')}: copies ran out during the launch, so the edges went again.`,
      );
    }
    if (originRequests > edgesUp) {
      return status(
        0,
        `The origin was asked ${plural(originRequests, 'time')} for one file. Every early visitor went all the way.`,
      );
    }
    if (!launching) {
      return {
        progress: 1,
        done: true,
        note: `${plural(originRequests, 'time')} for the whole crowd. Everybody else waited for that one copy.`,
      };
    }
    return status(
      0.3 + (0.6 * originRequests) / edgesUp,
      `Asked ${plural(originRequests, 'time')} so far.`,
    );
  },
};
