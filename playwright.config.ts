import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  // GitHub's runners render WebGL in software ~3x slower than a dev machine, and tests that
  // read many pixels (one screenshot each) can pass 60 s there.
  timeout: process.env.CI ? 180_000 : 60_000,
  use: { baseURL: 'http://localhost:4173', viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 },
  webServer: {
    command: 'npx vite build --mode test && npx vite preview --mode test',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium', launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } } }],
});
