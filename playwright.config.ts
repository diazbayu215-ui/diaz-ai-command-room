import { readFileSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import { DEMO_PORT, EMULATOR_PORT, EMULATOR_URL, LIVE_PORT, LIVE_URL, PASSCODE, SESSION_FILE, UNCONFIGURED_PORT } from './tests/e2e/world.ts';
import { CLAUDE_KEY, GEMINI_KEY } from './tests/emulator/provider-emulator.ts';

/** `next start` also reads .env.local. Empty values keep the real keys and settings of Diaz out of the tests. */
const BLANK = Object.fromEntries([...readFileSync('.env.example', 'utf8').matchAll(/^(?:#\s?)?([A-Z][A-Z0-9_]+)=/gm)].map(([, name]) => [name!, '']));

const KEYS = {
  ANTHROPIC_API_KEY: CLAUDE_KEY,
  GEMINI_API_KEY: GEMINI_KEY,
  CLAUDE_API_BASE_URL: EMULATOR_URL,
  GEMINI_API_BASE_URL: EMULATOR_URL,
};

/** Needs a finished `next build`; all servers share it. */
const app = (port: number, env: Record<string, string>) => ({
  command: `npx next start --hostname 127.0.0.1 --port ${port}`,
  url: `http://127.0.0.1:${port}/manifest.webmanifest`,
  env: { ...BLANK, USAGE_STORE: 'memory', ...env },
});

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: true,
  // Mostly waiting for servers, so more tests than half the processor cores can run at once.
  workers: '75%',
  timeout: 20_000,
  expect: { timeout: 8_000 },
  reporter: 'list',
  use: { baseURL: LIVE_URL, locale: 'id-ID', timezoneId: 'Asia/Jakarta', storageState: SESSION_FILE },
  projects: [
    { name: 'sign-in', testMatch: 'sign-in.setup.ts', use: { storageState: { cookies: [], origins: [] } } },
    { name: 'android', dependencies: ['sign-in'], use: devices['Pixel 7'] },
    { name: 'small android', dependencies: ['sign-in'], testMatch: 'layout.spec.ts', use: { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true } },
    { name: 'tablet', dependencies: ['sign-in'], testMatch: 'layout.spec.ts', use: devices['Galaxy Tab S9'] },
    { name: 'desktop', dependencies: ['sign-in'], testMatch: ['layout.spec.ts', 'team.spec.ts'], use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    { command: 'node tests/e2e/providers.ts', url: `${EMULATOR_URL}/calls`, env: { EMULATOR_PORT: String(EMULATOR_PORT), EMULATOR_CHUNK_MS: '2' } },
    app(LIVE_PORT, {
      ...KEYS,
      APP_PASSCODE: PASSCODE,
      SESSION_SECRET: 'hanya-untuk-uji-0123456789-abcdefghij',
      DAILY_BUDGET_USD: '10000',
      MONTHLY_BUDGET_USD: '100000',
      RATE_LIMIT_RUNS_PER_MINUTE: '1000',
      MAX_CONCURRENT_RUNS: '50',
    }),
    app(DEMO_PORT, {}),
    app(UNCONFIGURED_PORT, KEYS),
  ],
});
