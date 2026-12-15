/**
 * Topic accents. Each topic family has one color, used by UI components and
 * by the simulations. Components take an `accent` prop and paint with the
 * matching CSS variable, so the color follows the active theme.
 */

/** The topic families, which double as accent names. */
export type Accent = 'networking' | 'storage' | 'messaging' | 'consensus' | 'caching';

/** All accents, in the order topics are listed on the site. */
export const ACCENTS: readonly Accent[] = [
  'networking',
  'storage',
  'messaging',
  'consensus',
  'caching',
];

/** CSS color value for an accent, e.g. `var(--sp-storage)`. */
export function accentVar(accent: Accent): string {
  return `var(--sp-${accent})`;
}
