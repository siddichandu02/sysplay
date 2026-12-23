/**
 * Playwright config. End-to-end tests run against the production build
 * served by `vite preview`, so they check exactly what gets deployed.
 */
import { defineConfig, devices } from '@playwright/test';

/** Port for the preview server used only by e2e runs. */
const PREVIEW_PORT = 4173;
/** Without a GPU every canvas is drawn on the CPU; more pages than this starve each other. */
const LOCAL_WORKERS = 4;
const BASE_URL = `http://localhost:${PREVIEW_PORT}/sysplay/`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? undefined : LOCAL_WORKERS,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    // The offline worker would answer requests from its cache; only the
    // offline test turns it back on.
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
  ],
  webServer: {
    command: `npx vite preview --port ${PREVIEW_PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
  },
});
