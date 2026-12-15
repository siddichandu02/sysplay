/**
 * App shell: the frame around every page (ambient light, header, footer) and
 * the page transition. Pages only render their own content; the shell keys
 * the content on the route so the old page settles out before the new one
 * rises in, and scrolls back to the top in between.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { durations, easings, motionFor } from '../ui/motion';
import { AmbientLight } from './AmbientLight';
import { routeFor } from './routes';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';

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

  return (
    <div className="relative flex min-h-dvh flex-col">
      <AmbientLight colors={route.light} />
      <SiteHeader />
      <AnimatePresence mode="wait" initial={false} onExitComplete={() => window.scrollTo(0, 0)}>
        <motion.div
          key={route.path}
          className="flex-1"
          initial={{ opacity: 0, y: reduceMotion ? 0 : ENTER_RISE_PX }}
          animate={{ opacity: 1, y: 0, transition: motionFor('soft', reduceMotion) }}
          exit={{ opacity: 0, transition: { duration: durations.quick, ease: easings.out } }}
        >
          {children(location)}
        </motion.div>
      </AnimatePresence>
      <SiteFooter />
    </div>
  );
}
