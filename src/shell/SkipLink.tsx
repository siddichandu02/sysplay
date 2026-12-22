/**
 * SkipLink: the first thing a keyboard reaches on every page. It stays out
 * of sight until it gets focus, then glides in over the header and jumps
 * past the navigation to the page's own content.
 *
 * It is a button, not an `href="#main"` anchor: the site uses hash routing,
 * so a fragment link would be read as a route and leave the page.
 */
import { focusPageHeading } from './focusPage';

/** "Skip to content" for keyboard and screen reader users. */
export function SkipLink() {
  return (
    <button
      type="button"
      onClick={focusPageHeading}
      className="fixed top-3 left-3 z-[60] -translate-y-20 cursor-pointer rounded-full border border-line-strong bg-raised px-4 py-2.5 text-sm font-semibold text-ink shadow-soft transition-transform duration-300 ease-out focus-visible:translate-y-0 motion-reduce:transition-none"
    >
      Skip to content
    </button>
  );
}
