import { describe, expect, it } from 'vitest';
import { ConfigError, readServerConfig } from '@/config/env';
import { findModel, listModels } from '@/config/models';
import { findPrice } from '@/config/pricing';

const live = { ANTHROPIC_API_KEY: 'sk-ant-test-0001', GEMINI_API_KEY: 'AIza-test-0001' };

describe('demo mode', () => {
  it('turns on by itself only when no provider key exists', () => {
    expect(readServerConfig({}).demo).toBe(true);
    expect(readServerConfig({ ANTHROPIC_API_KEY: 'k' }).demo).toBe(false);
    expect(readServerConfig({ GEMINI_API_KEY: 'k' }).demo).toBe(false);
    expect(readServerConfig(live).demo).toBe(false);
  });

  it('obeys an explicit setting even when keys exist', () => {
    expect(readServerConfig({ ...live, DEMO_MODE: 'true' }).demo).toBe(true);
    expect(readServerConfig({ DEMO_MODE: 'off' }).demo).toBe(false);
  });

  it('treats blank keys copied from .env.example as missing', () => {
    const config = readServerConfig({ ANTHROPIC_API_KEY: '  ', GEMINI_API_KEY: '' });
    expect(config.keys.claude).toBeNull();
    expect(config.keys.gemini).toBeNull();
    expect(config.demo).toBe(true);
  });
});

describe('numeric settings', () => {
  it('reads budgets from the environment', () => {
    const config = readServerConfig({ DAILY_BUDGET_USD: '2.5', MONTHLY_BUDGET_USD: '30' });
    expect(config.budget.dailyUsd).toBe(2.5);
    expect(config.budget.monthlyUsd).toBe(30);
  });

  it('refuses a malformed budget instead of silently using a default', () => {
    expect(() => readServerConfig({ DAILY_BUDGET_USD: 'lima' })).toThrow(ConfigError);
    expect(() => readServerConfig({ MONTHLY_BUDGET_USD: '-1' })).toThrow(/MONTHLY_BUDGET_USD/);
  });

  it('never repeats the offending value in the error, in case it is a pasted secret', () => {
    expect(() => readServerConfig({ DAILY_BUDGET_USD: 'sk-ant-secret' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('sk-ant-secret') }),
    );
  });

  it('rejects an unknown time zone, because it decides when a budget day starts', () => {
    expect(() => readServerConfig({ BUDGET_TIMEZONE: 'Asia/Jkt' })).toThrow(/BUDGET_TIMEZONE/);
  });
});

describe('models', () => {
  it('can be replaced from the environment without touching the code', () => {
    const config = readServerConfig({ CLAUDE_MODEL: 'claude-sonnet-5-6', GEMINI_FAST_MODEL: 'gemini-helium' });
    expect(config.models.claudeMain).toBe('claude-sonnet-5-6');
    expect(config.models.geminiFast).toBe('gemini-helium');
  });

  it('offers a model that only the environment knows about', () => {
    const config = readServerConfig({ GEMINI_MODEL: 'gemini-9-future' });
    const spec = findModel('gemini-9-future', config);
    expect(spec?.provider).toBe('gemini');
    expect(listModels(config).map((model) => model.id)).toContain('gemini-9-future');
  });

  it('does not accept a model nobody configured', () => {
    expect(findModel('gpt-4o', readServerConfig({}))).toBeNull();
  });
});

describe('prices', () => {
  it('has no price for an unknown model rather than guessing one', () => {
    expect(findPrice('gemini-9-future', readServerConfig({ GEMINI_MODEL: 'gemini-9-future' }))).toBeNull();
  });

  it('lets MODEL_PRICES_JSON add and override prices', () => {
    const config = readServerConfig({
      MODEL_PRICES_JSON: JSON.stringify({
        'gemini-9-future': { input: 1, cachedInput: 0.1, output: 5 },
        'claude-opus-5-6': { input: 9, cachedInput: 0.9, cacheWrite: 11, output: 45 },
      }),
    });
    expect(findPrice('gemini-9-future', config)).toMatchObject({ input: 1, output: 5 });
    expect(findPrice('claude-opus-5-6', config)).toMatchObject({ input: 9, output: 45, cacheWrite: 11 });
  });

  it('rejects malformed price overrides', () => {
    expect(() => readServerConfig({ MODEL_PRICES_JSON: '{"x":{"input":"free"}}' })).toThrow(/MODEL_PRICES_JSON/);
    expect(() => readServerConfig({ MODEL_PRICES_JSON: 'not json' })).toThrow(/MODEL_PRICES_JSON/);
  });

  it('has a sourced price for every model in the built-in catalog', () => {
    const config = readServerConfig({});
    for (const model of listModels(config)) {
      const price = findPrice(model.id, config);
      expect(price, model.id).not.toBeNull();
      expect(price?.source, model.id).toMatch(/^https:\/\//);
    }
  });
});
