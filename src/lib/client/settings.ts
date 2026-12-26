import { DEFAULT_MODE } from '@/config/app';
import type { AgentId, ModelSelection } from '@/types/agents';
import type { PublicConfig } from '@/types/api';
import type { AppSettings } from '@/types/chat';
import type { RunSettings } from '@/types/run';

export const DEFAULT_SETTINGS: AppSettings = {
  mode: DEFAULT_MODE,
  agent: 'auto',
  models: {},
  maxOutputTokens: {},
  effort: 'auto',
  search: 'auto',
  instructions: { claude: '', gemini: '' },
  preferences: '',
  limits: {},
  known: { day: '', dayUsd: 0, month: '', monthUsd: 0 },
  lastThreadId: null,
  draft: '',
};

/** The chosen models, or the server's where the choice is empty or no longer offered. */
export function modelsInUse(settings: Pick<AppSettings, 'models'>, config: PublicConfig): ModelSelection {
  const pick = (slot: keyof ModelSelection) => {
    const chosen = settings.models[slot];
    return chosen && config.models.some((model) => model.id === chosen) ? chosen : config.defaults.models[slot];
  };
  return { claudeMain: pick('claudeMain'), claudeFast: pick('claudeFast'), geminiMain: pick('geminiMain'), geminiFast: pick('geminiFast') };
}

export function outputLimit(agent: AgentId, settings: AppSettings, config: PublicConfig): number {
  return settings.maxOutputTokens[agent] ?? config.defaults.maxOutputTokens[agent];
}

export function runSettings(settings: AppSettings, config: PublicConfig): RunSettings {
  return {
    models: modelsInUse(settings, config),
    effort: settings.effort,
    search: settings.search,
    maxOutputTokens: { claude: outputLimit('claude', settings, config), gemini: outputLimit('gemini', settings, config) },
    instructions: settings.instructions,
  };
}
