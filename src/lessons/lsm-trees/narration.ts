/**
 * Plain-language description of the LSM sandbox, read out politely to screen
 * readers as things change.
 */
import type { LsmSnapshot } from '../../sim/models/lsmTree';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Two or three sentences: what the store is busy with, and how the latest lookup went. */
export function describeLsm(snapshot: LsmSnapshot): string {
  const { outage, lastCrash, stalled, merge, tables, lastLookup } = snapshot;
  if (outage) {
    const lost = lastCrash?.lost ?? 0;
    if (lost > 0)
      return `The server crashed. ${plural(lost, 'value')} in memory had no log and are lost.`;
    return 'The server crashed. It reads its log to get the values in memory back.';
  }
  // No running count of memory here: it would be read out again for every write.
  const pile = stalled
    ? `Memory is full and there are already ${tables.length} tables on disk, so writes have to wait.`
    : `${plural(tables.length, 'table')} on disk.`;
  const merging = merge ? ` ${merge.inputs.length} of them are being merged into one.` : '';
  if (!lastLookup) return `${pile}${merging}`;
  const { key, found, reads } = lastLookup;
  const outcome = found ? `found key ${key}` : `learned that key ${key} does not exist`;
  return `${pile}${merging} The last lookup ${outcome} with ${plural(reads, 'read')} from disk.`;
}
