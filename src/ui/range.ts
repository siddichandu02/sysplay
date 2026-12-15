/**
 * Small numeric helpers for range controls.
 */

/** Fraction (0-1) of the way from min to max, clamped. An empty range gives 0. */
export function rangeFraction(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}
