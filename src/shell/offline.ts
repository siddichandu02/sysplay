/**
 * Registers the service worker (built from scripts/service-worker.ts) so the
 * site keeps working without a network after the first visit.
 *
 * Only production builds have a worker. Registration waits for the page to
 * finish loading, so downloading the whole site for offline use never
 * competes with the first paint. The first time the site becomes available
 * offline, a quiet toast says so once.
 */
import { showToast } from '../ui/toast';

/** Remembers that the "works offline" note has been shown in this browser. */
export const OFFLINE_READY_KEY = 'sysplay.offlineReady';

/** Starts offline support. Call once at startup. */
export function registerOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  // A worker already in charge means this browser has been offline-ready before.
  const firstInstall = !navigator.serviceWorker.controller;

  const register = () => {
    navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base })
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        if (firstInstall) announceOfflineReady();
      })
      .catch(() => {
        // Private windows and some browsers refuse workers; the site works without one.
      });
  };

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

/** Shows the "works offline" toast unless it has been shown before. */
function announceOfflineReady(): void {
  try {
    if (localStorage.getItem(OFFLINE_READY_KEY)) return;
    localStorage.setItem(OFFLINE_READY_KEY, '1');
  } catch {
    return;
  }
  showToast({
    title: 'SysPlay works offline now',
    description: 'Every lesson is saved in this browser, so it opens without a connection.',
    tone: 'success',
  });
}
