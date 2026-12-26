import 'server-only';
import type { AgentId, ModelSpec } from '@/types/agents';
import type { ServerConfig } from './env';

const ALL_EFFORTS = ['low', 'medium', 'high'] as const;

/**
 * Models offered in the settings screen. Any other model works too: name it in .env.local
 * (CLAUDE_MODEL, EXTRA_CLAUDE_MODELS, ...) and give it a price through MODEL_PRICES_JSON.
 */
const CATALOG: readonly ModelSpec[] = [
  {
    id: 'claude-opus-5-6',
    provider: 'claude',
    label: 'Claude Opus 5.6',
    description: 'Utama. Analisis, kode, dan sintesis. Data disimpan Anthropic 30 hari.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: 128_000,
    refusalFallback: true,
  },
  {
    id: 'claude-opus-5-5',
    provider: 'claude',
    label: 'Claude Opus 5.5',
    description: 'Setara harga Opus 5.6, untuk akun tanpa retensi data.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: 128_000,
    refusalFallback: true,
  },
  {
    id: 'claude-sonnet-5-6',
    provider: 'claude',
    label: 'Claude Sonnet 5.6',
    description: 'Setengah harga Opus, tetap kuat untuk kerja harian.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: 128_000,
    refusalFallback: true,
  },
  {
    id: 'claude-fable-5-2',
    provider: 'claude',
    label: 'Claude Fable 5.2',
    description: 'Paling mampu dan paling mahal. Untuk persoalan tersulit.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: 128_000,
    refusalFallback: true,
  },
  {
    id: 'claude-haiku-5-5',
    provider: 'claude',
    label: 'Claude Haiku 5.5',
    description: 'Cepat dan sangat murah. Untuk QUICK dan ringkasan.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: 128_000,
  },
  {
    id: 'gemini-helium',
    provider: 'gemini',
    label: 'Gemini Helium',
    description: 'Utama. Rekomendasi Google untuk pekerjaan umum.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: 65_536,
    recommendedMinOutputTokens: 32_768,
  },
  {
    id: 'gemini-4-neon',
    provider: 'gemini',
    label: 'Gemini 4 Neon',
    description: 'Lebih kuat dari Helium dengan penyelesaian cepat.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: 65_536,
    recommendedMinOutputTokens: 32_768,
    paidOnly: true,
  },
  {
    id: 'gemini-4-carbon',
    provider: 'gemini',
    label: 'Gemini 4 Carbon',
    description: 'Penalaran terdalam dari Google.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: 65_536,
    recommendedMinOutputTokens: 32_768,
    paidOnly: true,
  },
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'gemini',
    label: 'Gemini 3.5 Flash-Lite',
    description: 'Cepat dan murah. Untuk QUICK dan ringkasan.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: 65_536,
  },
];

function customSpec(id: string, provider: AgentId): ModelSpec {
  return {
    id,
    provider,
    label: id,
    description: 'Ditambahkan lewat konfigurasi server.',
    efforts: ALL_EFFORTS,
    maxOutputTokens: provider === 'claude' ? 128_000 : 65_536,
  };
}

export function listModels(config: ServerConfig): ModelSpec[] {
  const wanted: [string, AgentId][] = [
    [config.models.claudeMain, 'claude'],
    [config.models.claudeFast, 'claude'],
    ...config.extraModels.claude.map((id): [string, AgentId] => [id, 'claude']),
    [config.models.geminiMain, 'gemini'],
    [config.models.geminiFast, 'gemini'],
    ...config.extraModels.gemini.map((id): [string, AgentId] => [id, 'gemini']),
  ];
  const models = [...CATALOG];
  for (const [id, provider] of wanted) {
    if (!models.some((model) => model.id === id)) models.push(customSpec(id, provider));
  }
  return models;
}

export function findModel(id: string, config: ServerConfig): ModelSpec | null {
  return listModels(config).find((model) => model.id === id) ?? null;
}
