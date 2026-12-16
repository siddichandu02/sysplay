/**
 * React hook that keeps a scene's {@link RenderPalette} in step with the
 * theme. It returns a getter rather than state: draw callbacks run every
 * frame outside React, and a theme flip should not re-render the component.
 */
import { useEffect, useState } from 'react';
import { subscribeTheme } from '../ui/theme';
import { readPalette, type RenderPalette } from './palette';

/** Reads lazily and caches; `refresh` drops the cache after a theme change. */
function createPaletteSource() {
  let cached: RenderPalette | null = null;
  return {
    get: (): RenderPalette => (cached ??= readPalette()),
    refresh: () => {
      cached = readPalette();
    },
  };
}

/** A getter for the active theme's canvas colors, refreshed on theme change. */
export function usePalette(): () => RenderPalette {
  const [source] = useState(createPaletteSource);
  useEffect(() => subscribeTheme(source.refresh), [source]);
  return source.get;
}
