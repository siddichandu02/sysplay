/**
 * Plain-language description of the index sandbox, read out politely to
 * screen readers as things change.
 */
import type { TableSnapshot } from '../../sim/models/indexedTable';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Two or three sentences: the table, its index, and how the latest race went. */
export function describeIndex(snapshot: TableSnapshot): string {
  const { insert, pendingInserts, rows, pages, levels, pageKeys, lastResult } = snapshot;
  // No running count here: it would be read out again for every row.
  if (insert || pendingInserts > 0) {
    return insert?.splitting == null
      ? 'Adding rows. Each goes to the end of the table, and its value to its place in the index.'
      : 'An index page is too full and splits in two.';
  }
  const setup = `The table has ${rows} rows on ${plural(pages.length, 'page')}. The index has ${plural(levels.length, 'level')}, with up to ${pageKeys} keys to a page.`;
  if (!lastResult) return setup;
  const { matches, indexReads, scanReads, covering } = lastResult;
  const winner =
    indexReads === scanReads ? 'A tie.' : `The ${indexReads < scanReads ? 'index' : 'scan'} won.`;
  const how = covering ? ' without visiting the table' : '';
  return `${setup} The last query found ${plural(matches, 'row')}: the index took ${plural(indexReads, 'page read')}${how}, the full scan ${scanReads}. ${winner}`;
}
