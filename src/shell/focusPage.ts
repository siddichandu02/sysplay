/**
 * Moves keyboard focus to the current page's content. Shared by the page
 * transition (focus follows a navigation) and the skip link (focus jumps
 * past the header), so both land in the same place.
 */

/**
 * Focuses the page's main heading, or `<main>` itself if it has none.
 * The heading is made focusable from script only (tabIndex -1), so it never
 * becomes an extra Tab stop. Returns false when there is no page content yet.
 */
export function focusPageHeading(): boolean {
  const target =
    document.querySelector<HTMLElement>('main h1') ?? document.querySelector<HTMLElement>('main');
  if (!target) return false;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  return true;
}
