import 'server-only';
import type { ServerConfig } from '@/config/env';
import { findModel } from '@/config/models';
import type { AgentTeam } from '@/lib/agents';
import { providerSafeError } from '@/lib/agents/errors';
import { isProviderError } from '@/lib/agents/provider';
import type { AgentId } from '@/types/agents';
import type { ProviderStatus } from '@/types/api';

const KEEP_MS = 5 * 60_000;
const KEEP_FAILURE_MS = 30_000;
const MIN_REFRESH_MS = 5_000;

/** Answers "is the connection alive?" with free lookups, and does not ask more often than useful. */
export class StatusBoard {
  private readonly known = new Map<string, { at: number; status: ProviderStatus }>();
  private readonly asking = new Map<string, Promise<ProviderStatus>>();

  constructor(
    private readonly agents: AgentTeam,
    private readonly config: ServerConfig,
  ) {}

  async read(agent: AgentId, model: string, refresh: boolean): Promise<ProviderStatus> {
    const key = `${agent}:${model}`;
    const cached = this.known.get(key);
    if (cached) {
      const keep = refresh ? MIN_REFRESH_MS : cached.status.state === 'error' ? KEEP_FAILURE_MS : KEEP_MS;
      if (Date.now() - cached.at < keep) return cached.status;
    }
    let answer = this.asking.get(key);
    if (!answer) {
      answer = this.ask(agent, model).finally(() => this.asking.delete(key));
      this.asking.set(key, answer);
    }
    const status = await answer;
    this.known.set(key, { at: Date.now(), status });
    return status;
  }

  private async ask(agent: AgentId, model: string): Promise<ProviderStatus> {
    const label = findModel(model, this.config)?.label;
    const base = { agent, model, ...(label ? { modelLabel: label } : {}), checkedAt: new Date().toISOString() };
    const provider = this.agents[agent];
    if (!provider) return { ...base, state: 'not_configured', error: providerSafeError(agent, 'NOT_CONFIGURED') };
    if (provider.demo) return { ...base, state: 'demo' };
    try {
      await provider.check(model);
      return { ...base, state: 'connected' };
    } catch (error) {
      if (!isProviderError(error)) throw error;
      return { ...base, state: 'error', error: error.safe };
    }
  }
}
