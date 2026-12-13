import { resolve } from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'happy-dom',
    setupFiles: ['./tests/setup.ts'],
    // tests/e2e and the store images run in Playwright (playwright.config.ts, playwright.store.config.ts)
    exclude: [...configDefaults.exclude, 'tests/e2e/**', 'tests/store/*.spec.ts'],
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
});
