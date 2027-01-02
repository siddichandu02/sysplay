/**
 * Changes made to saved settings in another tab of the same site. Each store
 * (progress, theme, designs) keeps what it read from localStorage in memory,
 * so without this a second open tab keeps showing old data and, worse,
 * writes its old copy back over the newer one on its next save.
 *
 * The browser fires `storage` only in the OTHER tabs, never in the one that
 * wrote, so a store can react without echoing its own writes.
 */

/**
 * Calls `onChange` with the new stored text whenever another tab changes
 * `key` (null when it was removed or all storage was cleared). Returns the
 * function that stops listening.
 */
export function watchOtherTabs(key: string, onChange: (value: string | null) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handle = (event: StorageEvent) => {
    // A null key means the whole of localStorage was cleared.
    if (event.storageArea !== window.localStorage) return;
    if (event.key !== key && event.key !== null) return;
    onChange(event.key === null ? null : event.newValue);
  };
  window.addEventListener('storage', handle);
  return () => window.removeEventListener('storage', handle);
}
