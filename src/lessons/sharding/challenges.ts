/**
 * Metrics and challenges for the sharding lesson. Each is won by one idea:
 * place keys on a ring so a new server moves few of them, give every server
 * many points so the shares even out, and keep a viral key on several
 * servers, because no placement helps a key that is too much for one.
 *
 * Where keys go depends only on their names, never on chance. The tests next
 * to this file play every challenge on the real model.
 */
import { KEY_COUNT, MAX_SHARDS, SHARD_LIMIT, type ShardSnapshot } from '../../sim/models/shardRing';
import type { Challenge } from '../types';

/** What the sandbox reports a few times a second. */
export interface ShardMetrics extends Pick<
  ShardSnapshot,
  'placement' | 'moving' | 'lastChange' | 'hot' | 'hotCopies' | 'requestsPerSecond'
> {
  readonly servers: number;
  /** Keys on the fullest server, as a multiple of an even share. */
  readonly fullest: number;
  /** Requests per second the busiest server gets. */
  readonly busiest: number;
}

/** Keys that may move in the first challenge. An even share for a fifth server is 24. */
export const MOVE_LIMIT = 36;
/** Servers the second one asks for, and how far above an even share the fullest may be. */
export const FAIR_SERVERS = 5;
export const FAIR_SHARE = 1.25;
/** Traffic the third one has to be won at. */
export const VIRAL_TRAFFIC = 12;

/** Grow without reshuffling everything. */
export const makeRoom: Challenge<ShardMetrics> = {
  id: 'make-room',
  title: 'Make room',
  goal: `Add a server while no more than ${MOVE_LIMIT} of the ${KEY_COUNT} keys have to move.`,
  check({ placement, moving, lastChange, servers }) {
    const added = lastChange?.kind === 'add' ? lastChange.moved : null;
    if (added !== null && added <= MOVE_LIMIT) {
      if (moving === 0) {
        return {
          progress: 1,
          done: true,
          note: `Only ${added} keys moved, all of them to the new server.`,
        };
      }
      return { progress: 0.9, done: false, note: 'Just a few to copy this time.' };
    }
    if (placement === 'remainder') {
      return {
        progress: added === null ? 0 : 0.2,
        done: false,
        note:
          added === null
            ? 'Add a server and watch how many keys change colour.'
            : `${added} keys had to move. Is there a rule that leaves most of them alone?`,
      };
    }
    if (servers === MAX_SHARDS) {
      return { progress: 0.5, done: false, note: 'No room for another. Remove a server first.' };
    }
    return { progress: 0.6, done: false, note: 'Switching the rule moves keys once. Now add one.' };
  },
};

/** Even out the stretches of the ring. */
export const fairShares: Challenge<ShardMetrics> = {
  id: 'fair-shares',
  title: 'Fair shares',
  goal: `On the hash ring with ${FAIR_SERVERS} servers or more, get the fullest one within ${Math.round((FAIR_SHARE - 1) * 100)}% of an even share.`,
  check({ placement, servers, fullest, moving }) {
    if (placement !== 'ring') {
      return { progress: 0, done: false, note: 'Switch to the hash ring first.' };
    }
    if (servers < FAIR_SERVERS) {
      return {
        progress: 0.2,
        done: false,
        note: `The ring is in place. Now grow to ${FAIR_SERVERS} servers.`,
      };
    }
    if (moving > 0) return { progress: 0.5, done: false, note: 'Wait for the keys to arrive.' };
    const extra = Math.max(Math.round((fullest - 1) * 100), 0);
    if (fullest <= FAIR_SHARE) {
      return {
        progress: 1,
        done: true,
        note: `The fullest server has only ${extra}% more than an even share.`,
      };
    }
    return {
      progress: 0.5 + 0.45 / fullest,
      done: false,
      note: `The fullest server has ${extra}% more than an even share. Cut the ring into smaller pieces.`,
    };
  },
};

/** Survive a key everyone wants. */
export const goneViral: Challenge<ShardMetrics> = {
  id: 'gone-viral',
  title: 'Gone viral',
  goal: `Make one key go viral and keep every server under its limit, at ${VIRAL_TRAFFIC} requests per second or more.`,
  check({ hot, hotCopies, busiest, requestsPerSecond, moving }) {
    if (!hot) return { progress: 0, done: false, note: 'Switch the viral key on first.' };
    if (requestsPerSecond < VIRAL_TRAFFIC) {
      return {
        progress: 0.2,
        done: false,
        note: `Less traffic is not a fix. Go back to ${VIRAL_TRAFFIC} per second.`,
      };
    }
    if (busiest <= SHARD_LIMIT) {
      if (moving > 0) return { progress: 0.9, done: false, note: 'Wait for the keys to arrive.' };
      return {
        progress: 1,
        done: true,
        note: `${hotCopies} servers share the viral key, and nobody is over the limit.`,
      };
    }
    const progress = 0.3 + (0.6 * SHARD_LIMIT) / busiest;
    if (hotCopies === 1) {
      return {
        progress,
        done: false,
        note: 'That one key is more than a server can take. Moving it only moves the problem.',
      };
    }
    return {
      progress,
      done: false,
      note: 'Better, but not enough yet. Share the key wider, or even out the rest.',
    };
  },
};
