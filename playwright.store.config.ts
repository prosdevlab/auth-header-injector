import { defineConfig } from '@playwright/test';

// The Chrome Web Store images (`pnpm store:images`), made from the built extension. Not part of `pnpm test:e2e`.
export default defineConfig({
  testDir: 'tests/store',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  outputDir: 'test-results/store',
});
