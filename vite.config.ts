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

/**
 * Libraries that get chunks of their own. They change far less often than
 * our code, so after a deploy a returning visitor's browser still has them
 * and only downloads the app code again.
 */
const VENDOR_CHUNKS = [
  {
    name: 'react',
    test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/,
  },
  { name: 'motion', test: /node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/ },
];

export default defineConfig({
  base: BASE_PATH,
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: { groups: VENDOR_CHUNKS },
      },
    },
  },
});
