/**
 * Vitest config. Reuses the Vite config so tests see the same plugins and
 * aliases as the app, and runs component tests in jsdom.
 */
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
      css: false,
      restoreMocks: true,
    },
  }),
);
