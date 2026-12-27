/**
 * Plain-language description of the Raft election sandbox, read out politely
 * to screen readers as things change.
 */
import { serverName } from '../../render/scenes/raftScene';
import { MAJORITY, RAFT_SERVERS, type RaftSnapshot } from '../../sim/models/raft';

const times = (count: number) => (count === 1 ? 'once' : `${count} times in a row`);

/** A few short sentences: who leads, or why nobody does, and who is missing. */
export function describeRaft(snapshot: RaftSnapshot): string {
  const { leader, formerLeader, term, running, servers, failed, splitsNow } = snapshot;
  const parts: string[] = [];
  if (leader !== null) {
    parts.push(`Server ${serverName(leader)} leads in term ${term}.`);
    if (formerLeader !== null) {
      parts.push(`Server ${serverName(formerLeader)} still thinks it leads, from an older term.`);
    }
  } else if (running < MAJORITY) {
    parts.push(`Nobody can win an election. It takes ${MAJORITY} votes.`);
  } else if (failed === 'split') {
    parts.push(`No leader. The vote was split ${times(splitsNow)}.`);
  } else if (failed === 'too-soon') {
    parts.push('No leader. The timers run out before the votes are back.');
  } else {
    parts.push('No leader. The servers wait for the first timer to run out, then vote.');
  }
  const missing = servers.filter(({ state }) => state !== 'up');
  if (missing.length === 0) {
    parts.push(`All ${RAFT_SERVERS} servers are running.`);
  } else {
    const names = missing.map(({ id, state }) => {
      return `${serverName(id)} is ${state === 'down' ? 'down' : 'frozen'}`;
    });
    parts.push(
      `${running} of ${RAFT_SERVERS} servers ${running === 1 ? 'is' : 'are'} running: ${names.join(', ')}.`,
    );
  }
  return parts.join(' ');
}
