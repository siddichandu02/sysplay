/**
 * Pages that load in their own chunk. The home page and the shell come with
 * the first download; every other page (a lesson, the design board, the
 * design kit, the path and the progress map) is fetched when it is first
 * needed, so the first visit downloads far less.
 *
 * To keep navigation instant anyway, the chunks are fetched in the background
 * once the browser is idle after the first page has settled. A page that is
 * opened before its chunk arrives shows a quiet placeholder that only fades
 * in if the wait is noticeable, and a chunk that fails to load (an old tab
 * after a deploy, or no network) shows a calm message instead of a blank
 * screen.
 */
import { lazy, Suspense, type ComponentType } from 'react';
import { PageBoundary, PagePlaceholder } from './PageFallbacks';

/** A page component that loads on demand, plus a way to fetch it early. */
export interface LazyPage {
  /** Renders the page, loading its chunk first if needed. */
  readonly Page: ComponentType;
  /** Starts fetching the chunk; safe to call any number of times. */
  readonly preload: () => Promise<unknown>;
}

/** How long to wait after start-up before fetching pages in the background. */
const IDLE_PRELOAD_DELAY_MS = 1500;

/**
 * Wraps a dynamic import as a page. `pick` takes the component out of the
 * module, so pages keep their named exports. The import runs at most once:
 * `preload` and the first render share the same promise.
 *
 * If the chunk fails, Vite's preload error handler may swallow the error and
 * hand back `undefined`; `pick` then throws, which the error boundary turns
 * into the failed-to-load message.
 */
export function lazyPage<M>(load: () => Promise<M>, pick: (module: M) => ComponentType): LazyPage {
  let pending: Promise<{ default: ComponentType }> | null = null;
  const fetchPage = () => {
    pending ??= load().then((module) => ({ default: pick(module) }));
    return pending;
  };
  const Loaded = lazy(fetchPage);

  function Page() {
    return (
      <PageBoundary>
        <Suspense fallback={<PagePlaceholder />}>
          <Loaded />
        </Suspense>
      </PageBoundary>
    );
  }

  return {
    Page,
    // Background fetches must never surface as unhandled rejections; a real
    // visit to the page reports the failure through the boundary.
    preload: () => fetchPage().catch(() => undefined),
  };
}

/**
 * Fetches the given pages one after another once the browser is idle, so a
 * later click finds its chunk already there. Returns a function that cancels
 * whatever has not started yet.
 */
export function preloadWhenIdle(pages: readonly LazyPage[]): () => void {
  let cancelled = false;
  const idle =
    window.requestIdleCallback ??
    ((callback: () => void) => window.setTimeout(callback, IDLE_PRELOAD_DELAY_MS));

  const timer = window.setTimeout(() => {
    idle(async () => {
      for (const page of pages) {
        if (cancelled) return;
        await page.preload();
      }
    });
  }, IDLE_PRELOAD_DELAY_MS);

  return () => {
    cancelled = true;
    window.clearTimeout(timer);
  };
}
