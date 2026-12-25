import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  // GitHub's runners render WebGL in software 3-6x slower than a dev machine (the same commit
  // has run twice as slow on one runner as on another), so a test that reads pixels from
  // several screenshots can pass 60 s, or even 180 s, there.
  timeout: process.env.CI ? 300_000 : 60_000,
  // One frame of a 100x100 map has taken over 8 s there: Playwright's own 5 s are over before it is drawn.
  expect: { timeout: process.env.CI ? 60_000 : 5_000 },
  use: { baseURL: 'http://localhost:4173', viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 },
  webServer: {
    command: 'npx vite build --mode test && npx vite preview --mode test',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium', launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } } }],
});
