/**
 * The color each kind of component wears on the design board and in the tray.
 */
import type { PartKind } from '../../sim/design';

/** Color of each kind, by topic family. The client is outside the system, so it has none. */
export const KIND_COLORS: Readonly<Record<PartKind, string>> = {
  client: 'var(--sp-ink)',
  balancer: 'var(--sp-networking)',
  server: 'var(--sp-networking)',
  cache: 'var(--sp-caching)',
  queue: 'var(--sp-messaging)',
  database: 'var(--sp-storage)',
};
