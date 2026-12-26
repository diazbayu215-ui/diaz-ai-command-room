import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  globalIgnores(['.next/**', 'node_modules/**', 'next-env.d.ts', 'playwright-report/**', 'test-results/**', 'public/sw.js']),
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // API keys must never reach the logs, so all logging goes through src/lib/security/log.ts.
      'no-console': 'error',
    },
  },
  {
    files: ['scripts/**', 'tests/**', 'src/lib/security/log.ts'],
    rules: { 'no-console': 'off' },
  },
]);
