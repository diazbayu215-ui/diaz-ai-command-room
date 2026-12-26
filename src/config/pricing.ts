import 'server-only';
import type { ModelPrice } from '@/types/agents';
import type { ServerConfig } from './env';

/** Anthropic's own price list. */
const CLAUDE = { source: 'https://platform.claude.com/docs/en/about-claude/pricing', checkedAt: '2026-12-26' };

/** Google's official cookbook, updated 2026-12-25. Compare with https://ai.google.dev/pricing. */
const GEMINI = {
  source: 'https://github.com/google-gemini/cookbook/blob/main/examples/Cost_Estimation_And_Health_Monitoring.ipynb',
  checkedAt: '2026-12-26',
};

/** USD per one million tokens, standard tier. Override with MODEL_PRICES_JSON. */
const PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-opus-5-6': { input: 4, cachedInput: 0.2, cacheWrite: 5, output: 20, ...CLAUDE },
  'claude-opus-5-5': { input: 4, cachedInput: 0.2, cacheWrite: 5, output: 20, ...CLAUDE },
  'claude-opus-5': { input: 5, cachedInput: 0.5, cacheWrite: 6.25, output: 25, ...CLAUDE },
  'claude-opus-4-8': { input: 5, cachedInput: 0.5, cacheWrite: 6.25, output: 25, ...CLAUDE },
  'claude-sonnet-5-6': { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10, ...CLAUDE },
  'claude-sonnet-5-5': { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10, ...CLAUDE },
  'claude-sonnet-5': { input: 2, cachedInput: 0.2, cacheWrite: 2.5, output: 10, ...CLAUDE },
  'claude-fable-5-2': { input: 8, cachedInput: 0.2, cacheWrite: 10, output: 40, ...CLAUDE },
  'claude-haiku-5-5': {
    input: 0.1,
    cachedInput: 0.01,
    cacheWrite: 0.125,
    output: 0.5,
    longPrompt: { aboveTokens: 100_000, input: 0.5, cachedInput: 0.05, cacheWrite: 0.625, output: 2.5 },
    ...CLAUDE,
  },
  'gemini-4-carbon': { input: 4, cachedInput: 0.2, output: 20, ...GEMINI },
  'gemini-4-neon': { input: 3, cachedInput: 0.15, output: 15, ...GEMINI },
  'gemini-helium': { input: 1.5, cachedInput: 0.075, output: 7.5, ...GEMINI },
  'gemini-4-hydrogen': { input: 1.5, cachedInput: 0.075, output: 7.5, ...GEMINI },
  'gemini-3.5-flash-lite': { input: 0.3, cachedInput: 0.03, output: 2.5, ...GEMINI },
};

/** Null means "unknown". Callers must treat that as a reason to stop, not as free. */
export function findPrice(model: string, config: ServerConfig): ModelPrice | null {
  return config.priceOverrides[model] ?? PRICES[model] ?? null;
}
