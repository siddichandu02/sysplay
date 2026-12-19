/**
 * Scrolling between a lesson's parts. The site uses hash routing, so plain
 * `#id` links would change the route; buttons call this instead. Like a real
 * link, it also moves keyboard focus, to the part's heading.
 */

/** Element id of a part's heading, which takes focus when the learner jumps there. */
export const chapterTitleId = (id: string): string => `${id}-title`;

/** Scrolls the section with `id` into view and focuses its heading; smooth unless reduced motion is on. */
export function scrollToChapter(id: string, reduceMotion: boolean | null): void {
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  document.getElementById(chapterTitleId(id))?.focus({ preventScroll: true });
}
