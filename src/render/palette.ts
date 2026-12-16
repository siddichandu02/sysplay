/**
 * Canvas colors. Canvases can't use CSS variables directly, so scenes read
 * the active theme's values once into a {@link RenderPalette} and read them
 * again when the theme changes (see `useRenderPalette`). Names say what a
 * color means in a simulation, not which topic it belongs to.
 */

/** Theme colors a scene paints with. */
export interface RenderPalette {
  /** Requests in flight. */
  request: string;
  /** Healthy, finished, good. */
  served: string;
  /** Dropped, failed, over the limit. */
  dropped: string;
  /** Routing pieces such as a load balancer. */
  balancer: string;
  /** Under pressure but still coping. */
  warm: string;
  ink: string;
  mist: string;
  line: string;
  base: string;
  raised: string;
}

/** Which CSS variable feeds each palette entry. */
const PALETTE_VARIABLES: Record<keyof RenderPalette, string> = {
  request: '--sp-networking',
  served: '--sp-storage',
  dropped: '--sp-consensus',
  balancer: '--sp-messaging',
  warm: '--sp-caching',
  ink: '--sp-ink',
  mist: '--sp-mist',
  line: '--sp-line-strong',
  base: '--sp-base',
  raised: '--sp-base-raised',
};

/** Reads the current theme's colors from the document. */
export function readPalette(root: Element = document.documentElement): RenderPalette {
  const style = getComputedStyle(root);
  const entries = Object.entries(PALETTE_VARIABLES).map(([key, variable]) => [
    key,
    style.getPropertyValue(variable).trim(),
  ]);
  return Object.fromEntries(entries) as unknown as RenderPalette;
}
