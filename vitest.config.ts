/**
 * Vitest config. Reuses the Vite config so tests see the same plugins and
 * aliases as the app. Component tests run in jsdom; the simulations never
 * touch the DOM, so their tests skip the slow job of setting one up.
 */
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

const SIM_TESTS = 'src/sim/**/*.test.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      css: false,
      restoreMocks: true,
      projects: [
        {
          extends: true,
          test: { name: 'sim', environment: 'node', include: [SIM_TESTS] },
        },
        {
          extends: true,
          test: {
            name: 'app',
            environment: 'jsdom',
            setupFiles: ['./src/test/setup.ts'],
            include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
            exclude: [SIM_TESTS],
          },
        },
      ],
    },
  }),
);
