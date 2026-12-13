import { defineConfig, devices } from '@playwright/test';

// Not Vite's default 4173, which other projects on the same machine often have
// open (strictPort then fails the run). E2E_PORT overrides it.
const PORT = Number(process.env.E2E_PORT ?? 4317);

/**
 * End-to-end tests (REQUIREMENTS.md Q-4) against the production build.
 * Run `npm run build` first; CI does this automatically.
 *
 * Strategy:
 * - `iphone-webkit` always verifies Safari-engine iPhone layout & viewport fit
 *   (`gameday-fit.spec.ts` locally; `gameday-fit`, `wide-font`, and `practice`
 *   on Linux CI where WebKit runs cleanly in parallel).
 * - `iphone-chromium` runs the remaining full workflow, persistence, handoff,
 *   backup, play-cards, help, wide-font, and offline-SW suites in parallel at
 *   iPhone 17 mobile dimensions (fast and rock-solid on Windows and Linux).
 */
const WEBKIT_SPECS = process.env.CI
  ? /(gameday-fit|wide-font|practice)\.spec\.ts/
  : /gameday-fit\.spec\.ts/;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: process.env.CI ? undefined : 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/next5/`,
    trace: 'retain-on-failure',
    // Start past the first-run intro; e2e/help.spec.ts tests it from a fresh phone.
    storageState: {
      cookies: [],
      origins: [{ origin: `http://localhost:${PORT}`, localStorage: [{ name: 'next5.introSeen', value: '1' }] }],
    },
  },
  projects: [
    {
      // Full functional & offline-PWA suite at iPhone 17 size (402×874 pt).
      name: 'iphone-chromium',
      testIgnore: WEBKIT_SPECS,
      use: { ...devices['Pixel 7'], viewport: { width: 402, height: 874 } },
    },
    {
      // Safari's engine at iPhone 17 size (≈402×874 pt) for iOS layout/viewport fidelity.
      // On Windows, runs right after Chromium finishes so Windows WebKit never
      // stalls under CPU contention from another browser process. On Linux CI,
      // both engines run in parallel.
      name: 'iphone-webkit',
      testMatch: WEBKIT_SPECS,
      ...(process.platform === 'win32' && !process.env.CI ? { dependencies: ['iphone-chromium'] } : {}),
      use: { ...devices['iPhone 15 Pro'], viewport: { width: 402, height: 874 } },
    },
  ],
  webServer: {
    command: `node ./node_modules/vite/bin/vite.js preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/next5/`,
    reuseExistingServer: !process.env.CI,
  },
});
