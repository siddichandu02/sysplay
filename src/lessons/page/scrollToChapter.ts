/**
 * Scrolling between a lesson's parts. The site uses hash routing, so plain
 * `#id` links would change the route; buttons call this instead.
 */

/** Scrolls the section with `id` into view; smooth unless reduced motion is on. */
export function scrollToChapter(id: string, reduceMotion: boolean | null): void {
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}
