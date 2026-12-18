/**
 * Metrics and challenges for the database indexes lesson. Each is won by one
 * idea: asking for so many rows that reading the whole table is cheaper,
 * wide index pages that keep the tree shallow, and a covering index that
 * never has to visit the table.
 *
 * Every check judges the page reads of a finished race, which follow from
 * the setup and not from which row the query happened to pick. The tests
 * next to this file play each one across many seeds to prove it.
 */
import type { Challenge, ChallengeStatus } from '../types';

/** What the sandbox reports a few times a second. */
export interface IndexMetrics {
  /** Rows in the table now. */
  readonly rows: number;
  /** Rows the next query will match. */
  readonly matches: number;
  readonly covering: boolean;
  /** The latest finished race, or null before one. */
  readonly race: {
    readonly rows: number;
    readonly matches: number;
    readonly covering: boolean;
    readonly scanReads: number;
    readonly indexReads: number;
  } | null;
}

/** Rows the table needs for the second challenge, and the reads allowed. */
export const FULL_TABLE_ROWS = 60;
export const MAX_LOOKUP_READS = 3;
/** "A wide query" matches at least this many rows. */
export const WIDE_MATCHES = 24;

/** No progress yet: the note says what to do about it. */
const notYet = (note: string): ChallengeStatus => ({ progress: 0, done: false, note });

/** Find out that an index can be the slow way. */
export const makeTheIndexLose: Challenge<IndexMetrics> = {
  id: 'make-the-index-lose',
  title: 'Make the index lose',
  goal: 'Find a query where reading the whole table takes fewer page reads than using the index.',
  check({ race }) {
    if (!race) return notYet('Watch the first race finish.');
    const { indexReads, scanReads } = race;
    if (indexReads > scanReads) {
      return {
        progress: 1,
        done: true,
        note: `${indexReads} reads against ${scanReads}. Fetching rows one by one added up.`,
      };
    }
    return {
      progress: Math.min(indexReads / (scanReads + 1), 0.95),
      done: false,
      note: `Index ${indexReads}, full scan ${scanReads}. What makes the index read more?`,
    };
  },
};

/** A shallow tree needs wide pages. */
export const threeReads: Challenge<IndexMetrics> = {
  id: 'three-reads',
  title: 'Three reads',
  goal: `Fill the table to ${FULL_TABLE_ROWS} rows, then look up a single row in ${MAX_LOOKUP_READS} page reads or fewer, including fetching it from the table.`,
  check({ rows, matches, covering, race }) {
    if (rows < FULL_TABLE_ROWS) {
      return {
        progress: (rows / FULL_TABLE_ROWS) * 0.5,
        done: false,
        note: `${rows} of ${FULL_TABLE_ROWS} rows. Keep adding.`,
      };
    }
    if (matches > 1) return notYet('Set the query to find a single row.');
    if (covering) return notYet('Turn the covering index off. This row comes from the table.');
    if (!race || race.rows < FULL_TABLE_ROWS || race.matches > 1 || race.covering) {
      return { progress: 0.5, done: false, note: 'Table full. Waiting for the next lookup.' };
    }
    if (race.indexReads > MAX_LOOKUP_READS) {
      return {
        progress: 0.5,
        done: false,
        note: `${race.indexReads} reads, one for each level and one for the row. Make the tree flatter.`,
      };
    }
    return {
      progress: 1,
      done: true,
      note: `${race.indexReads} reads to find one row in ${race.rows}. Wide pages, shallow tree.`,
    };
  },
};

/** The way to answer a wide query from the index after all. */
export const winTheWideOne: Challenge<IndexMetrics> = {
  id: 'win-the-wide-one',
  title: 'Win the wide one',
  goal: `With a query that finds ${WIDE_MATCHES} or more rows, get the index to beat the full scan.`,
  check({ matches, race }) {
    if (matches < WIDE_MATCHES) return notYet(`Ask for ${WIDE_MATCHES} rows or more.`);
    if (!race || race.matches < WIDE_MATCHES) return notYet('Waiting for the next race.');
    const { indexReads, scanReads } = race;
    if (indexReads < scanReads) {
      return {
        progress: 1,
        done: true,
        note: `${indexReads} reads against ${scanReads}, without touching the table.`,
      };
    }
    return {
      progress: Math.min(scanReads / (indexReads + 1), 0.95),
      done: false,
      note: race.covering
        ? `Index ${indexReads}, full scan ${scanReads}. No fetching now, so make its pages hold more, or grow the table.`
        : `Index ${indexReads}, full scan ${scanReads}. Most of those reads fetch rows. Can it skip that?`,
    };
  },
};
