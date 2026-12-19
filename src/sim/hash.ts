/**
 * A small string hash for simulations that place things by hash. Unlike the
 * seeded RNG, it gives a name the same number in every run, which is the
 * whole point of hashing: anyone can work out where a key lives.
 */

/** One more than the largest value {@link hash32} returns. */
export const HASH_SPACE = 2 ** 32;

/** Hashes a string to a whole number in [0, 2^32). Not for anything security related. */
export function hash32(text: string): number {
  // FNV-1a, then a mixing step: names that differ in one character would
  // otherwise land close together.
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}
