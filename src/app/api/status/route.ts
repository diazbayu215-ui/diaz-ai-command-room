import { findModel } from '@/config/models';
import { apiRoute, jsonResponse } from '@/lib/server/http';
import type { AgentId } from '@/types/agents';

/** Connection state of both agents for the models Diaz selected. The checks cost nothing. */
export const GET = apiRoute(async (request, { config, status }) => {
  const query = new URL(request.url).searchParams;
  const refresh = query.get('refresh') === '1';
  const modelFor = (agent: AgentId, fallback: string) => {
    const wanted = query.get(agent);
    return wanted && findModel(wanted, config)?.provider === agent ? wanted : fallback;
  };
  const providers = await Promise.all([
    status.read('claude', modelFor('claude', config.models.claudeMain), refresh),
    status.read('gemini', modelFor('gemini', config.models.geminiMain), refresh),
  ]);
  return jsonResponse({ providers });
});
