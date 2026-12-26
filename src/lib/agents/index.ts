import 'server-only';
import type { ServerConfig } from '@/config/env';
import { findModel } from '@/config/models';
import type { AgentId } from '@/types/agents';
import { ClaudeAgent } from './claude';
import { DemoAgent } from './demo';
import { GeminiAgent } from './gemini';
import type { AgentProvider } from './provider';

/** Null marks an agent without an API key. */
export type AgentTeam = Record<AgentId, AgentProvider | null>;

export function createAgents(config: ServerConfig, options: { maxRetries?: number; demoPaceMs?: number } = {}): AgentTeam {
  if (config.demo) {
    return { claude: new DemoAgent('claude', options.demoPaceMs), gemini: new DemoAgent('gemini', options.demoPaceMs) };
  }
  const { maxRetries } = options;
  return {
    claude: config.keys.claude
      ? new ClaudeAgent({
          apiKey: config.keys.claude,
          baseUrl: config.baseUrls.claude,
          maxRetries,
          refusalFallback: (model) => findModel(model, config)?.refusalFallback ?? false,
        })
      : null,
    gemini: config.keys.gemini
      ? new GeminiAgent({ apiKey: config.keys.gemini, baseUrl: config.baseUrls.gemini, maxRetries })
      : null,
  };
}
