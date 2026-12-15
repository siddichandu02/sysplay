/**
 * Vite build config.
 *
 * The site is served from GitHub Pages under /sysplay/, so every asset URL is
 * built against that base. Routing uses a HashRouter, which means no server
 * rewrites are needed for deep links.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Public path the app is deployed under on GitHub Pages. */
const BASE_PATH = '/sysplay/';

export default defineConfig({
  base: BASE_PATH,
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
