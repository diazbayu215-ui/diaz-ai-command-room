import { describe, expect, it } from 'vitest';
import { readServerConfig } from '@/config/env';
import { publicConfig } from '@/lib/server/public-config';

const SECRETS = {
  ANTHROPIC_API_KEY: 'sk-ant-rahasia-claude',
  GEMINI_API_KEY: 'AIzaRahasiaGemini000000000000',
  APP_PASSCODE: 'kata-sandi-rahasia',
  SESSION_SECRET: 'x'.repeat(40),
  UPSTASH_REDIS_REST_URL: 'https://redis.internal.example',
  UPSTASH_REDIS_REST_TOKEN: 'token-redis-rahasia',
};

describe('publicConfig', () => {
  it('tells the browser what it needs and none of the secrets', () => {
    const shown = publicConfig(readServerConfig(SECRETS));
    expect(shown).toMatchObject({ demo: false, configured: { claude: true, gemini: true }, budget: { dailyUsd: 5 } });
    expect(shown.models.find((model) => model.id === 'claude-opus-5-6')!.price).toMatchObject({ input: 4, output: 20 });
    const text = JSON.stringify(shown);
    for (const secret of Object.values(SECRETS)) expect(text).not.toContain(secret);
  });

  it('says whether there is a passcode, but not which', () => {
    expect(publicConfig(readServerConfig(SECRETS)).passcode).toBe(true);
    expect(publicConfig(readServerConfig({ DEMO_MODE: 'true' })).passcode).toBe(false);
  });
});
