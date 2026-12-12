import { defineConfig } from '@playwright/test';

// End-to-end tests: the built extension in Playwright's Chromium (tests/e2e/fixtures.ts). Unit tests stay
// in Vitest, which skips tests/e2e.
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.spec.ts',
  // Each test launches its own browser with the extension loaded.
  workers: 1,
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // Traces from tests/e2e/fixtures.ts, kept only for tests that failed.
  preserveOutput: 'failures-only',
});
