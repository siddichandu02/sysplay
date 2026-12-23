/**
 * App shell: the frame around every page (ambient light, header, footer) and
 * the page transition. Pages only render their own content; the shell keys
 * the content on the route so the old page settles out before the new one
 * rises in, and scrolls back to the top in between.
 *
 * After a page change, focus moves to the new page's heading and the
 * document title updates, so keyboard and screen reader users land on the
 * new content instead of being left on a nav link. A skip link, the first
 * Tab stop, jumps to the same place without a navigation.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { durations, easings, motionFor } from '../ui/motion';
import { AmbientLight } from './AmbientLight';
import { HOME_ROUTE, routeFor } from './routes';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import { SkipLink } from './SkipLink';
import { focusPageHeading } from './focusPage';

/** Name used in page titles; home keeps the full title from index.html. */
const SITE_NAME = 'SysPlay';
const HOME_TITLE = 'SysPlay: learn system design by playing with it';

/** How far, in pixels, a page rises as it enters. */
const ENTER_RISE_PX = 14;

/** Props for {@link AppShell}. */
export interface AppShellProps {
  /** Renders the page for a location; called again for the page that is leaving. */
  children: (location: ReturnType<typeof useLocation>) => ReactNode;
}

/** Wraps the routed page in the site frame and animates page changes. */
export function AppShell({ children }: AppShellProps) {
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const route = routeFor(location.pathname);
  // The first page load keeps the browser's normal focus; only later changes move it.
  const [firstKey] = useState(location.key);

  // Pages below a route (a lesson) set their own title.
  const ownsTitle = route.path === location.pathname || route === HOME_ROUTE;
  useEffect(() => {
    if (!ownsTitle) return;
    document.title = route.path === '/' ? HOME_TITLE : `${route.label} | ${SITE_NAME}`;
  }, [route, ownsTitle]);

  return (
    <div className="relative flex min-h-dvh flex-col">
      <AmbientLight colors={route.light} />
      <SkipLink />
      <SiteHeader />
      <AnimatePresence mode="wait" initial={false} onExitComplete={() => window.scrollTo(0, 0)}>
        <motion.div
          key={location.pathname}
          className="flex-1"
          initial={{ opacity: 0, y: reduceMotion ? 0 : ENTER_RISE_PX }}
          animate={{ opacity: 1, y: 0, transition: motionFor('soft', reduceMotion) }}
          exit={{ opacity: 0, transition: { duration: durations.quick, ease: easings.out } }}
        >
          {location.key !== firstKey && <FocusHeading />}
          {children(location)}
        </motion.div>
      </AnimatePresence>
      <SiteFooter />
    </div>
  );
}

/** Longest wait, in milliseconds, for a page that is still loading its chunk. */
const FOCUS_WAIT_MS = 5000;

/**
 * Focuses the page's main heading when a page mounts after a navigation.
 * A page whose chunk is still on its way has no heading yet, so this keeps
 * watching the page until the heading shows up (or gives up after a while).
 */
function FocusHeading() {
  useEffect(() => {
    if (focusPageHeading()) return undefined;
    const observer = new MutationObserver(() => {
      if (focusPageHeading()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(() => observer.disconnect(), FOCUS_WAIT_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);
  return null;
}
