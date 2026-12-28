/**
 * What a lazily loaded page shows while its chunk is on the way, and when it
 * could not be fetched at all. Used by shell/lazyPage.tsx.
 */
import { motion } from 'framer-motion';
import { Component, type ReactNode } from 'react';
import { Button } from '../ui/Button';

/** Waits this long before the placeholder fades in, so quick loads never flash. */
const PLACEHOLDER_DELAY_S = 0.3;

/**
 * Soft skeleton shown while a page's chunk is on its way. It fills the screen
 * so the footer stays below the fold: a short placeholder showed the footer
 * first and then shoved it down when the page arrived (a big layout shift).
 */
export function PagePlaceholder() {
  return (
    <motion.div
      className="mx-auto grid min-h-dvh max-w-6xl content-start gap-6 px-6 pt-10 pb-16 sm:pt-14"
      aria-busy="true"
      aria-label="Loading page"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { delay: PLACEHOLDER_DELAY_S } }}
    >
      <div className="h-12 w-2/3 max-w-md motion-safe:animate-pulse rounded-card bg-surface" />
      <div className="h-80 motion-safe:animate-pulse rounded-panel border border-line bg-surface" />
    </motion.div>
  );
}

/** Whether the page under the boundary failed to load. */
interface PageBoundaryState {
  failed: boolean;
}

/** Catches a page chunk that failed to load and explains what to do. */
export class PageBoundary extends Component<{ children: ReactNode }, PageBoundaryState> {
  override state: PageBoundaryState = { failed: false };

  static getDerivedStateFromError(): PageBoundaryState {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="relative mx-auto max-w-6xl px-6 pt-10 pb-16 sm:pt-14">
        <h1 className="text-headline font-semibold">This page didn’t load</h1>
        <p className="mt-4 max-w-[52ch] text-body text-mist" role="alert">
          The site may have been updated since this tab was opened, or the connection dropped.
          Reload to try again; your progress is saved in this browser.
        </p>
        <div className="mt-6">
          <Button onClick={() => window.location.reload()}>Reload</Button>
        </div>
      </main>
    );
  }
}
