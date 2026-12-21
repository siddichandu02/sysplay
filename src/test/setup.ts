/**
 * Shared test setup: DOM matchers for Testing Library and cleanup between
 * tests. jsdom lacks matchMedia, which framer-motion uses to read the
 * reduced-motion preference, so a quiet stub is installed. jsdom has no
 * canvas either; getContext returns null and canvases simply don't draw.
 * It doesn't scroll, so the scroll calls (the palette keeps its highlight
 * in view) do nothing.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

if (!window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  });
}

HTMLCanvasElement.prototype.getContext = () => null;

Element.prototype.scrollIntoView = () => undefined;
Element.prototype.scrollTo = () => undefined;
