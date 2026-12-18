/**
 * Plain-language description of the replication sandbox, read out politely
 * to screen readers as things change.
 */
import { SERVER_NAMES, type ReplicaSnapshot } from '../../sim/models/replicaSet';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Two or three sentences: who leads, what is wrong, and how reads are doing. */
export function describeReplicas(snapshot: ReplicaSnapshot): string {
  const { leader, leaderless, down, blocked, lastFailover, staleReads, results } = snapshot;
  const name = SERVER_NAMES[leader];
  if (leaderless) {
    return `Leader ${name} is down. Nobody can write until a follower takes over.`;
  }
  // No live lag here: it changes with every write and would be read out each time.
  let state = `Server ${name} leads and the others follow.`;
  if (down !== null) {
    state = `Server ${name} leads. Server ${SERVER_NAMES[down]} is down.`;
    if (lastFailover?.from === down) {
      state += ` ${plural(lastFailover.savedLost, 'saved write')} lost with it.`;
    }
  }
  if (blocked) state += ' Writes are stuck waiting for followers.';
  if (results.length === 0) return state;
  return `${state} ${staleReads === 0 ? 'Recent reads all found their write.' : 'Some recent reads were out of date.'}`;
}
