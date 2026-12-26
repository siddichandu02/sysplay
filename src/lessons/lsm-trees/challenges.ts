/**
 * Metrics and challenges for the LSM trees lesson. Each is won by one idea:
 * without its log a crash empties memory for good, without merging the
 * tables pile up under every lookup, and Bloom filters make a deep pile
 * cheap to search for something that isn't there.
 *
 * Every check judges a finished lookup or crash against the setup that made
 * it, not against lucky timing. The tests next to this file play each one
 * across many seeds to prove it.
 */
import type { LookupTarget } from '../../sim/models/lsmTree';
import type { Challenge } from '../types';

/** What the sandbox reports a few times a second. */
export interface LsmMetrics {
  /** Keys in memory now. */
  readonly inMemory: number;
  /** Tables on disk now. */
  readonly tables: number;
  readonly logging: boolean;
  readonly bloomFilters: boolean;
  readonly target: LookupTarget;
  /** The latest finished lookup, or null before one. */
  readonly lookup: {
    readonly target: LookupTarget;
    readonly reads: number;
    readonly tables: number;
  } | null;
  /** The latest crash, or null before one. */
  readonly crash: { readonly lost: number; readonly recovered: number } | null;
}

/** Values one crash has to wipe out in the first challenge. */
export const LOST_VALUES = 5;
/** Tables one lookup has to read in the second. */
export const DEEP_READS = 9;
/** For the third: how many tables there have to be, and the reads allowed. */
export const PILE_TABLES = 6;
export const MAX_MISS_READS = 1;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Find out what the log is for by doing without it. */
export const makeACrashHurt: Challenge<LsmMetrics> = {
  id: 'make-a-crash-hurt',
  title: 'Make a crash hurt',
  goal: `Crash the server in a way that loses ${LOST_VALUES} or more values for good.`,
  check({ inMemory, logging, crash }) {
    if (crash && crash.lost >= LOST_VALUES) {
      return {
        progress: 1,
        done: true,
        note: `${crash.lost} values gone. They were only in memory, and nothing wrote them down.`,
      };
    }
    if (logging) {
      return {
        progress: 0,
        done: false,
        note: crash?.recovered
          ? `All ${crash.recovered} came back. Where did the server get them from?`
          : 'Crash it and watch what comes back.',
      };
    }
    return {
      progress: Math.min(inMemory / LOST_VALUES, 1) * 0.9,
      done: false,
      // No live count: the note would change with every write.
      note:
        inMemory >= LOST_VALUES
          ? `No log, and ${LOST_VALUES} or more values in memory. Crash it now.`
          : `No log. Wait until memory holds ${LOST_VALUES} values.`,
    };
  },
};

/** Let the pile grow until lookups suffer. */
export const buryAKey: Challenge<LsmMetrics> = {
  id: 'bury-a-key',
  title: 'Bury a key',
  goal: `Get a single lookup to read ${DEEP_READS} or more tables.`,
  check({ lookup, tables }) {
    const reads = lookup?.reads ?? 0;
    if (reads >= DEEP_READS) {
      return {
        progress: 1,
        done: true,
        note: `${reads} reads for one key. This is what merging is there to prevent.`,
      };
    }
    const hint =
      tables < DEEP_READS
        ? `${plural(tables, 'table')} on disk. How do you get more to pile up?`
        : `${tables} tables now. Which key makes a lookup go through all of them?`;
    return {
      progress: Math.min(Math.max(reads, tables * 0.8) / DEEP_READS, 0.95),
      done: false,
      note: hint,
    };
  },
};

/** Search a deep pile without reading it. */
export const nothingThere: Challenge<LsmMetrics> = {
  id: 'nothing-there',
  title: 'Nothing there',
  goal: `With ${PILE_TABLES} or more tables on disk, look for a key that doesn’t exist using at most ${MAX_MISS_READS} read.`,
  check({ lookup, tables, target, bloomFilters }) {
    if (
      lookup?.target === 'missing' &&
      lookup.tables >= PILE_TABLES &&
      lookup.reads <= MAX_MISS_READS
    ) {
      return {
        progress: 1,
        done: true,
        note: `${lookup.tables} tables ruled out with ${plural(lookup.reads, 'read')}.`,
      };
    }
    if (target !== 'missing') {
      return { progress: 0, done: false, note: 'Set lookups to ask for a key that is not there.' };
    }
    if (tables < PILE_TABLES) {
      return {
        progress: (tables / PILE_TABLES) * 0.5,
        done: false,
        note: `${tables} of ${PILE_TABLES} tables. Let them pile up first.`,
      };
    }
    return {
      progress: 0.6,
      done: false,
      note: bloomFilters
        ? 'Filters on. Waiting for the next lookup.'
        : `${plural(lookup?.reads ?? 0, 'read')} to find nothing. Can a table say no without being read?`,
    };
  },
};
