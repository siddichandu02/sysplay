/**
 * Plain-language description of the CDN sandbox, read out politely to screen
 * readers as things change. Based on steady numbers, not on single messages.
 */
import { CITY_NAMES, type EdgeSnapshot } from '../../sim/models/edgeNetwork';
import { plural } from '../../ui/words';

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** A few short sentences: where visitors go, how much the edges answer, and what is wrong. */
export function describeNetwork(snapshot: EdgeSnapshot): string {
  const { edges, cities, failover, hitShare, farWaitMs, launching, launch, version } = snapshot;
  const parts = [
    `Three cities, each with an edge nearby, and one origin far away. ${percent(hitShare)} of visitors get their file from an edge. The far city waits about ${Math.round(farWaitMs / 10) * 10} ms.`,
  ];
  if (edges.some(({ state }) => state === 'failing')) {
    parts.push('An edge is about to break.');
  } else if (failover && edges[failover.edge]?.state === 'down') {
    const name = CITY_NAMES[failover.edge].toLowerCase();
    const stuck = cities.filter(({ edge }) => edge === failover.edge).length;
    parts.push(
      stuck > 0
        ? `The ${name} edge is down, and DNS answers that still point there send visitors into nothing.`
        : `The ${name} edge is down. DNS sends its visitors to the next nearest edge, which is further away.`,
    );
  }
  const stale = edges.filter(({ copies }) => copies.some((copy) => copy?.stale)).length;
  if (stale > 0) {
    parts.push(
      `The origin has version ${version}, but ${stale} ${stale === 1 ? 'edge still hands' : 'edges still hand'} out older copies.`,
    );
  }
  if (launching && launch) {
    parts.push(
      `A new file is out. The origin was asked for it ${plural(launch.originRequests, 'time')}.`,
    );
  }
  return parts.join(' ');
}
