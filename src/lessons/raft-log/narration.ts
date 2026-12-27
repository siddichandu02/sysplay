/**
 * Plain-language description of the Raft log sandbox, read out politely to
 * screen readers as things change.
 */
import { serverName } from '../../render/scenes/raftScene';
import { MAJORITY, RAFT_SERVERS } from '../../sim/models/raft';
import type { LogServerView, LogSnapshot } from '../../sim/models/raftLog';

const names = (servers: readonly LogServerView[]) =>
  servers.map(({ id }) => serverName(id)).join(' and ');

/** A few short sentences: who leads, what gets confirmed, and who is missing. */
export function describeLog(snapshot: LogSnapshot): string {
  const { leader, formerLeader, reach, servers, cut, inStep } = snapshot;
  const parts: string[] = [];
  if (leader === null) {
    parts.push('No leader, so nothing is confirmed. The servers are voting.');
  } else {
    const name = serverName(leader);
    parts.push(
      reach >= MAJORITY
        ? `Server ${name} leads and confirms writes.`
        : `Server ${name} leads but reaches only ${reach} of ${RAFT_SERVERS} servers, so it can’t confirm anything.`,
    );
  }
  if (formerLeader !== null) {
    parts.push(
      `Server ${serverName(formerLeader)} still leads an older term and collects writes it can’t confirm.`,
    );
  }
  if (cut) {
    const alone = servers.filter(({ cutOff }) => cutOff);
    parts.push(`The network is cut. ${names(alone)} ${alone.length === 1 ? 'is' : 'are'} alone.`);
  }
  const down = servers.filter(({ up }) => !up);
  if (down.length > 0) parts.push(`Crashed: ${names(down)}.`);
  if (inStep) parts.push('All five logs agree.');
  else if (!cut && down.length === 0 && leader !== null) parts.push('Some logs are catching up.');
  return parts.join(' ');
}
