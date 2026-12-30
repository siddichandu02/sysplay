/**
 * Search for the command palette: ranks a small list of entries (lessons,
 * scenarios, pages, actions) against what the learner typed.
 *
 * The list is tiny, so this is a plain scored scan with no index. Every word
 * of the query has to match somewhere: in the title, a keyword or the detail
 * line. Matches at the start of a word count most, then matches inside a
 * word, and as a last resort the letters of the word in order inside the
 * title ("ldbl" finds "Load balancing"), so typos of the lazy kind still land.
 */

/** Anything the palette can list. */
export interface Searchable {
  readonly title: string;
  /** One line under the title. Searched, but counts less. */
  readonly detail: string;
  /** Extra words that should find this entry. */
  readonly keywords: readonly string[];
}

/** A character range in the title, `[start, end)`, for highlighting. */
export type Mark = readonly [number, number];

/** One result with its score and which parts of the title matched. */
export interface SearchHit<T extends Searchable> {
  readonly item: T;
  readonly score: number;
  /** Ranges of the title to highlight, sorted and not overlapping. */
  readonly marks: readonly Mark[];
}

/** Points for a query word, by where it matched. */
const SCORE = {
  titleStart: 100,
  titleWord: 60,
  titleInside: 30,
  keywordWord: 40,
  keywordInside: 15,
  detailWord: 12,
  titleLetters: 6,
} as const;

/** Left and right single quotes, folded into a plain apostrophe. */
const CURLY_APOSTROPHES = /[\u2018\u2019]/g;

/** A whole title equal to the query beats everything else. */
const EXACT_BONUS = 200;

/** Shortest query word that may match inside a word or by letters; shorter ones only match word starts. */
const MIN_LOOSE_LENGTH = 2;

/**
 * Lower case without accents, so "Cafe" finds "Café". Curly apostrophes become
 * straight ones: phone keyboards type "little’s" while a keyword may say
 * "Little's", and the lesson text says "Little’s". Keeps the length of the
 * text the same for plain Latin titles, which keeps marks aligned.
 */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(CURLY_APOSTROPHES, "'")
    .toLowerCase();
}

/** The query split into folded words. */
export function queryWords(query: string): string[] {
  return fold(query)
    .split(/[\s,]+/)
    .filter((word) => word.length > 0);
}

/** Index of `word` at the start of a word in `text`, or -1. */
function wordStart(text: string, word: string): number {
  let from = 0;
  for (;;) {
    const at = text.indexOf(word, from);
    if (at === -1) return -1;
    if (at === 0 || !/[a-z0-9]/.test(text[at - 1] ?? '')) return at;
    from = at + 1;
  }
}

/** Positions of the letters of `word` in order inside `text`, or null. */
function lettersInOrder(text: string, word: string): number[] | null {
  const found: number[] = [];
  let from = 0;
  for (const letter of word) {
    const at = text.indexOf(letter, from);
    if (at === -1) return null;
    found.push(at);
    from = at + 1;
  }
  return found;
}

/** How one query word matched an entry. */
interface WordMatch {
  score: number;
  marks: Mark[];
}

/** The best way `word` matches `item`, or null if it doesn't. */
function matchWord(item: Searchable, title: string, word: string): WordMatch | null {
  const loose = word.length >= MIN_LOOSE_LENGTH;
  const start = wordStart(title, word);
  if (start === 0) return { score: SCORE.titleStart, marks: [[0, word.length]] };
  if (start > 0) return { score: SCORE.titleWord, marks: [[start, start + word.length]] };

  const keywords = item.keywords.map(fold);
  if (keywords.some((keyword) => wordStart(keyword, word) !== -1)) {
    return { score: SCORE.keywordWord, marks: [] };
  }
  const inside = loose ? title.indexOf(word) : -1;
  if (inside !== -1) return { score: SCORE.titleInside, marks: [[inside, inside + word.length]] };
  if (loose && keywords.some((keyword) => keyword.includes(word))) {
    return { score: SCORE.keywordInside, marks: [] };
  }
  if (wordStart(fold(item.detail), word) !== -1) return { score: SCORE.detailWord, marks: [] };

  const letters = loose ? lettersInOrder(title, word) : null;
  if (letters) {
    const spread = (letters.at(-1) ?? 0) - (letters[0] ?? 0) + 1;
    return {
      // Letters close together look more like what was meant.
      score: SCORE.titleLetters * (word.length / spread),
      marks: letters.map((at): Mark => [at, at + 1]),
    };
  }
  return null;
}

/** Sorts ranges and joins the ones that touch or overlap. */
export function mergeMarks(marks: readonly Mark[]): Mark[] {
  const sorted = [...marks].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/**
 * The entries that match every word of `query`, best first. Ties keep the
 * order of `items`, so lessons stay in learning order. An empty query
 * returns everything in the given order.
 */
export function search<T extends Searchable>(items: readonly T[], query: string): SearchHit<T>[] {
  const words = queryWords(query);
  if (words.length === 0) return items.map((item) => ({ item, score: 0, marks: [] }));

  const hits: SearchHit<T>[] = [];
  for (const item of items) {
    const title = fold(item.title);
    let score = 0;
    const marks: Mark[] = [];
    let missed = false;
    for (const word of words) {
      const match = matchWord(item, title, word);
      if (!match) {
        missed = true;
        break;
      }
      score += match.score;
      marks.push(...match.marks);
    }
    if (missed) continue;
    if (title === words.join(' ')) score += EXACT_BONUS;
    hits.push({ item, score, marks: mergeMarks(marks) });
  }
  // Array sort is stable, so equal scores keep their place.
  return hits.sort((a, b) => b.score - a.score);
}

/** A title cut into plain and highlighted pieces, for rendering marks. */
export function splitByMarks(
  title: string,
  marks: readonly Mark[],
): { text: string; marked: boolean }[] {
  const pieces: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const [start, end] of marks) {
    if (start > at) pieces.push({ text: title.slice(at, start), marked: false });
    pieces.push({ text: title.slice(start, end), marked: true });
    at = end;
  }
  if (at < title.length) pieces.push({ text: title.slice(at), marked: false });
  return pieces;
}
