/**
 * Slows down the text a sandbox reads out. Its description changes many times
 * a second, and a live region would read every version in full, talking over
 * the learner. Here a new sentence is passed on soon, while a sentence whose
 * numbers merely moved waits much longer.
 */
import { useEffect, useRef, useState } from 'react';

/** Shortest gap between two different sentences. Roughly the time it takes to hear one. */
export const SENTENCE_GAP_MS = 2500;
/** Shortest gap when only the numbers have changed. */
export const NUMBERS_GAP_MS = 15_000;

/** `text` with every number blanked out, so "3 dropped" and "4 dropped" compare equal. */
export function wordsOf(text: string): string {
  return text.replace(/\d+(?:[.,]\d+)*/g, '#');
}

/** How long to wait between reading out `spoken` and `next`. */
export function calmGapMs(spoken: string, next: string): number {
  return wordsOf(spoken) === wordsOf(next) ? NUMBERS_GAP_MS : SENTENCE_GAP_MS;
}

/** `text`, updated no faster than a person can listen. Always ends on the latest version. */
export function useCalmText(text: string): string {
  const [spoken, setSpoken] = useState(text);
  const spokenAtMs = useRef(-Infinity);

  useEffect(() => {
    if (text === spoken) return undefined;
    const dueMs = spokenAtMs.current + calmGapMs(spoken, text) - performance.now();
    const timer = setTimeout(
      () => {
        spokenAtMs.current = performance.now();
        setSpoken(text);
      },
      Math.max(0, dueMs),
    );
    return () => clearTimeout(timer);
  }, [text, spoken]);

  return spoken;
}
