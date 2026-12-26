import 'server-only';
import { z } from 'zod';
import type { AgentId, ModelPrice, ModelSelection } from '@/types/agents';

type Environment = Record<string, string | undefined>;

/** Raised for a setting the app cannot run with. The message names the variable, never its value. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  constructor(
    readonly variable: string,
    problem: string,
  ) {
    super(`${variable}: ${problem}`);
  }
}

export interface ServerConfig {
  demo: boolean;
  keys: Record<AgentId, string | null>;
  baseUrls: Record<AgentId, string>;
  models: ModelSelection;
  extraModels: Record<AgentId, string[]>;
  maxOutputTokens: Record<AgentId, number>;
  priceOverrides: Record<string, ModelPrice>;
  allowUnpriced: boolean;
  searchPrice: { usdPerThousand: number; source: string; checkedAt: string } | null;
  budget: { dailyUsd: number; monthlyUsd: number; warningRatio: number; timezone: string };
  auth: { passcode: string | null; secret: string | null; sessionDays: number };
  appOrigin: string | null;
  stepTimeoutMs: number;
  /** Longest time one request may run; 0 means no limit (a normal server). */
  runDeadlineMs: number;
  rateLimit: { runsPerMinute: number; concurrentRuns: number };
  usage: {
    kind: 'file' | 'redis' | 'memory';
    directory: string;
    redis: { url: string; token: string } | null;
  };
}

/**
 * Google Search grounding on Gemini 3 and newer: USD 14 per 1,000 searches after a monthly
 * free allowance. The free allowance is ignored, so the estimate errs on the high side.
 */
const DEFAULT_SEARCH_PRICE = {
  usdPerThousand: 14,
  source: 'https://ai.google.dev/gemini-api/docs/pricing',
  checkedAt: '2026-12-26',
};

const ratesSchema = z.object({
  input: z.number().nonnegative(),
  cachedInput: z.number().nonnegative(),
  cacheWrite: z.number().nonnegative().optional(),
  output: z.number().nonnegative(),
});

const priceOverridesSchema = z.record(
  z.string().min(1),
  ratesSchema.extend({
    longPrompt: ratesSchema.extend({ aboveTokens: z.number().int().positive() }).optional(),
    source: z.string().optional(),
    checkedAt: z.string().optional(),
  }),
);

function text(env: Environment, name: string): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}

function list(env: Environment, name: string): string[] {
  return (text(env, name) ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function number(env: Environment, name: string, fallback: number, range: { min: number; max: number; integer?: boolean }): number {
  const raw = text(env, name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < range.min || value > range.max || (range.integer && !Number.isInteger(value))) {
    throw new ConfigError(name, `harus berupa ${range.integer ? 'bilangan bulat' : 'angka'} antara ${range.min} dan ${range.max}`);
  }
  return value;
}

function flag(env: Environment, name: string, fallback: boolean): boolean {
  const raw = text(env, name)?.toLowerCase();
  if (raw === undefined) return fallback;
  if (['true', '1', 'on', 'yes'].includes(raw)) return true;
  if (['false', '0', 'off', 'no'].includes(raw)) return false;
  throw new ConfigError(name, 'harus true atau false');
}

function url(env: Environment, name: string, fallback: string): string {
  const raw = text(env, name) ?? fallback;
  if (!URL.canParse(raw) || !/^https?:$/.test(new URL(raw).protocol)) throw new ConfigError(name, 'harus berupa URL http(s)');
  return raw.replace(/\/+$/, '');
}

function timezone(env: Environment): string {
  const zone = text(env, 'BUDGET_TIMEZONE') ?? 'Asia/Jakarta';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return zone;
  } catch {
    throw new ConfigError('BUDGET_TIMEZONE', 'bukan zona waktu yang dikenal, contoh yang benar: Asia/Jakarta');
  }
}

function priceOverrides(env: Environment): Record<string, ModelPrice> {
  const raw = text(env, 'MODEL_PRICES_JSON');
  if (raw === null) return {};
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ConfigError('MODEL_PRICES_JSON', 'bukan JSON yang sah');
  }
  const parsed = priceOverridesSchema.safeParse(json);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join('.') || 'isi';
    throw new ConfigError('MODEL_PRICES_JSON', `tidak sesuai format pada "${where}"`);
  }
  return Object.fromEntries(
    Object.entries(parsed.data).map(([model, price]) => [
      model,
      { ...price, source: price.source ?? 'MODEL_PRICES_JSON', checkedAt: price.checkedAt ?? '' },
    ]),
  );
}

function searchPrice(env: Environment): ServerConfig['searchPrice'] {
  if (text(env, 'GEMINI_SEARCH_USD_PER_1000') === null) return DEFAULT_SEARCH_PRICE;
  return {
    usdPerThousand: number(env, 'GEMINI_SEARCH_USD_PER_1000', 0, { min: 0, max: 1_000 }),
    source: 'GEMINI_SEARCH_USD_PER_1000',
    checkedAt: '',
  };
}

function auth(env: Environment): ServerConfig['auth'] {
  const passcode = text(env, 'APP_PASSCODE');
  const secret = text(env, 'SESSION_SECRET');
  if (passcode !== null && passcode.length < 8) throw new ConfigError('APP_PASSCODE', 'minimal 8 karakter');
  if (secret !== null && secret.length < 32) throw new ConfigError('SESSION_SECRET', 'minimal 32 karakter acak');
  return { passcode, secret, sessionDays: number(env, 'SESSION_DAYS', 30, { min: 1, max: 365, integer: true }) };
}

function usage(env: Environment): ServerConfig['usage'] {
  const redisUrl = text(env, 'UPSTASH_REDIS_REST_URL') ?? text(env, 'KV_REST_API_URL');
  const redisToken = text(env, 'UPSTASH_REDIS_REST_TOKEN') ?? text(env, 'KV_REST_API_TOKEN');
  const redis = redisUrl && redisToken ? { url: redisUrl.replace(/\/+$/, ''), token: redisToken } : null;
  // Serverless hosts have no lasting disk, so a file there would only look durable.
  const serverless = Boolean(text(env, 'VERCEL') ?? text(env, 'AWS_LAMBDA_FUNCTION_NAME') ?? text(env, 'NETLIFY'));
  const choice = text(env, 'USAGE_STORE')?.toLowerCase() ?? 'auto';
  const directory = text(env, 'DATA_DIR') ?? '.data';
  switch (choice) {
    case 'auto':
      return { kind: redis ? 'redis' : serverless ? 'memory' : 'file', directory, redis };
    case 'redis':
      if (!redis) throw new ConfigError('USAGE_STORE', 'redis membutuhkan UPSTASH_REDIS_REST_URL dan UPSTASH_REDIS_REST_TOKEN');
      return { kind: 'redis', directory, redis };
    case 'file':
    case 'memory':
      return { kind: choice, directory, redis };
    default:
      throw new ConfigError('USAGE_STORE', 'harus auto, file, redis, atau memory');
  }
}

export function readServerConfig(env: Environment = process.env): ServerConfig {
  const keys = { claude: text(env, 'ANTHROPIC_API_KEY'), gemini: text(env, 'GEMINI_API_KEY') };
  const demoSetting = text(env, 'DEMO_MODE')?.toLowerCase() ?? 'auto';
  const onVercel = text(env, 'VERCEL') !== null;
  const appOrigin = text(env, 'APP_ORIGIN');
  if (appOrigin !== null && !URL.canParse(appOrigin)) throw new ConfigError('APP_ORIGIN', 'harus berupa URL lengkap');

  return {
    // A half-configured app must fail honestly instead of mixing simulated text into real answers.
    demo: demoSetting === 'auto' ? !keys.claude && !keys.gemini : flag(env, 'DEMO_MODE', false),
    keys,
    // Set explicitly, so ANTHROPIC_BASE_URL and similar variables of other tools never apply here.
    baseUrls: {
      claude: url(env, 'CLAUDE_API_BASE_URL', 'https://api.anthropic.com'),
      gemini: url(env, 'GEMINI_API_BASE_URL', 'https://generativelanguage.googleapis.com'),
    },
    models: {
      claudeMain: text(env, 'CLAUDE_MODEL') ?? 'claude-opus-5-6',
      claudeFast: text(env, 'CLAUDE_FAST_MODEL') ?? 'claude-haiku-5-5',
      geminiMain: text(env, 'GEMINI_MODEL') ?? 'gemini-helium',
      geminiFast: text(env, 'GEMINI_FAST_MODEL') ?? 'gemini-3.5-flash-lite',
    },
    extraModels: { claude: list(env, 'EXTRA_CLAUDE_MODELS'), gemini: list(env, 'EXTRA_GEMINI_MODELS') },
    maxOutputTokens: {
      claude: number(env, 'CLAUDE_MAX_OUTPUT_TOKENS', 16_000, { min: 1_024, max: 128_000, integer: true }),
      gemini: number(env, 'GEMINI_MAX_OUTPUT_TOKENS', 32_768, { min: 1_024, max: 65_536, integer: true }),
    },
    priceOverrides: priceOverrides(env),
    allowUnpriced: flag(env, 'ALLOW_UNPRICED_MODELS', false),
    searchPrice: searchPrice(env),
    budget: {
      dailyUsd: number(env, 'DAILY_BUDGET_USD', 5, { min: 0, max: 100_000 }),
      monthlyUsd: number(env, 'MONTHLY_BUDGET_USD', 50, { min: 0, max: 1_000_000 }),
      warningRatio: number(env, 'BUDGET_WARNING_RATIO', 0.8, { min: 0.1, max: 1 }),
      timezone: timezone(env),
    },
    auth: auth(env),
    appOrigin: appOrigin ? new URL(appOrigin).origin : null,
    stepTimeoutMs: number(env, 'STEP_TIMEOUT_SECONDS', 240, { min: 1, max: 3_600 }) * 1_000,
    runDeadlineMs: number(env, 'MAX_RUN_SECONDS', onVercel ? 280 : 0, { min: 0, max: 86_400 }) * 1_000,
    rateLimit: {
      runsPerMinute: number(env, 'RATE_LIMIT_RUNS_PER_MINUTE', 10, { min: 1, max: 1_000, integer: true }),
      concurrentRuns: number(env, 'MAX_CONCURRENT_RUNS', 2, { min: 1, max: 50, integer: true }),
    },
    usage: usage(env),
  };
}
