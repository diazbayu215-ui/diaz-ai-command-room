import { defineConfig } from 'vitest/config';
import base from './vitest.config.ts';

/** "npm run test:live": small calls to the real providers. They cost money, so no other command runs them. */
export default defineConfig({
  resolve: base.resolve,
  test: {
    include: ['tests/live/**/*.test.ts'],
    environment: 'node',
    testTimeout: 240_000,
    // A failed call was already paid for; repeating it is a decision for Diaz.
    retry: 0,
    reporters: ['verbose'],
  },
});
