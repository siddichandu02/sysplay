/**
 * Plain-language description of the sharding sandbox, read out politely to
 * screen readers as things change.
 */
import {
  KEY_COUNT,
  SHARD_LIMIT,
  SHARD_NAMES,
  type ShardSnapshot,
} from '../../sim/models/shardRing';

/** A few short sentences: the rule, what is moving, and who has too much to do. */
export function describeShards(snapshot: ShardSnapshot): string {
  const { placement, activeCount, servers, moving, lastChange, hot } = snapshot;
  const rule =
    placement === 'ring'
      ? `${activeCount} servers on a hash ring.`
      : `${activeCount} servers, picked by the remainder of the hash.`;
  const parts = [rule];
  // The live count of keys on the move would be read out all the time.
  if (moving > 0) parts.push('Keys are being copied to their new servers.');
  else if (lastChange)
    parts.push(`The last change moved ${lastChange.moved} of ${KEY_COUNT} keys.`);
  if (hot) {
    const holders = servers.filter((server) => server.hot).map(({ id }) => SHARD_NAMES[id]);
    parts.push(`The viral key is on ${holders.join(', ')}.`);
  }
  const over = servers.filter(({ load }) => load > SHARD_LIMIT).map(({ id }) => SHARD_NAMES[id]);
  parts.push(
    over.length === 0
      ? 'Every server is under its limit.'
      : `Over the limit and turning requests away: ${over.join(', ')}.`,
  );
  return parts.join(' ');
}
