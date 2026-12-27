/**
 * Small helpers for the words lessons, scenes and narration put together
 * from live numbers ("1 read", "3 reads").
 */

/**
 * A count followed by its noun, with an "s" unless the count is exactly 1.
 * Only for nouns that make their plural that way; spell the rest out.
 */
export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}
