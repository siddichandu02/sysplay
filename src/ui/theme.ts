/**
 * Theme store: dark or light, kept on html[data-theme] and remembered in
 * localStorage. Dark is the default. A tiny inline script in index.html
 * applies the saved theme before first paint so the page never flashes.
 *
 * Kept outside React so the toggle, canvases and anything else can read or
 * subscribe to it without a provider. A theme picked in another open tab is
 * followed here too, so the tabs never disagree.
 */
import { watchOtherTabs } from './otherTabs';

/** The two themes SysPlay ships. */
export type Theme = 'dark' | 'light';

/** localStorage key; index.html reads the same key before React loads. */
export const THEME_STORAGE_KEY = 'sysplay.theme';

const listeners = new Set<() => void>();

function isTheme(value: unknown): value is Theme {
  return value === 'dark' || value === 'light';
}

/** The theme currently applied to the document. */
export function getTheme(): Theme {
  const value = document.documentElement.dataset.theme;
  return isTheme(value) ? value : 'dark';
}

/** Theme saved from an earlier visit, or null if there is none (or storage is blocked). */
export function readStoredTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

/** Puts a theme on the document and browser bar, then notifies subscribers. */
function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#0A0B14' : '#EEF1F8');
  listeners.forEach((listener) => listener());
}

/** Applies a theme to the document, saves it and notifies subscribers. */
export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private mode or blocked storage: the theme still applies for this visit.
  }
  applyTheme(theme);
}

// Follow the other tab without saving again: it already did.
watchOtherTabs(THEME_STORAGE_KEY, (value) => {
  const theme = isTheme(value) ? value : 'dark';
  if (theme !== getTheme()) applyTheme(theme);
});

/** Registers a change listener; returns the unsubscribe function. */
export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Point the theme change grows out from, in viewport pixels. */
export interface RevealOrigin {
  x: number;
  y: number;
}

/** Length of the circular reveal between themes, in milliseconds. */
const REVEAL_MS = 620;

/**
 * Switches theme with a soft circular reveal from `origin` where the browser
 * supports view transitions, or a plain swap otherwise. Reduced motion always
 * gets the plain swap.
 */
export function switchTheme(theme: Theme, origin?: RevealOrigin): void {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!origin || reduceMotion || typeof document.startViewTransition !== 'function') {
    setTheme(theme);
    return;
  }

  const transition = document.startViewTransition(() => setTheme(theme));
  // The circle has to reach the farthest corner of the viewport.
  const radius = Math.hypot(
    Math.max(origin.x, window.innerWidth - origin.x),
    Math.max(origin.y, window.innerHeight - origin.y),
  );
  transition.ready
    .then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${origin.x}px ${origin.y}px)`,
            `circle(${radius}px at ${origin.x}px ${origin.y}px)`,
          ],
        },
        {
          duration: REVEAL_MS,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    })
    .catch(() => undefined);
}
