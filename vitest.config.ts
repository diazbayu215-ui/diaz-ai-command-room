import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@tests': fileURLToPath(new URL('./tests', import.meta.url)),
      // "server-only" throws outside a React Server bundle; the tests run server code directly.
      'server-only': fileURLToPath(new URL('./tests/setup/server-only.ts', import.meta.url)),
    },
  },
  test: {
    include: ['tests/{unit,integration,components}/**/*.test.{ts,tsx}'],
    environment: 'node',
    setupFiles: ['./tests/setup/env.ts', './tests/setup/dom.ts'],
    testTimeout: 15_000,
    restoreMocks: true,
    unstubEnvs: true,
  },
});
