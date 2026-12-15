/**
 * Handles deploys that happen while a tab is open. Each deploy replaces the
 * site, and although recent hashed assets are carried forward, a very old tab
 * can still ask for a chunk that no longer exists. Vite reports that as a
 * `vite:preloadError` event; instead of a broken page we show a toast that
 * offers a reload.
 */
import { showToast } from './toast';

let shown = false;

/** Shows the "new version" toast once per page load. */
export function announceNewVersion(): void {
  if (shown) return;
  shown = true;
  showToast({
    title: 'A new version of SysPlay is out',
    description: 'Reload to get it. Your progress is saved in this browser.',
    tone: 'info',
    duration: null,
    action: { label: 'Reload', onClick: () => window.location.reload() },
  });
}

/** Starts listening for failed chunk loads. Call once at startup. */
export function listenForNewVersion(): void {
  window.addEventListener('vite:preloadError', (event) => {
    // Stop Vite from throwing; the toast explains what happened instead.
    event.preventDefault();
    announceNewVersion();
  });
}
