import 'server-only';
import { readServerConfig, type ServerConfig } from '@/config/env';
import { createAgents, type AgentTeam } from '@/lib/agents';
import { logInfo } from '@/lib/security/log';
import { RateLimiter } from '@/lib/security/rate-limit';
import { accessPolicy, type AccessPolicy } from '@/lib/security/session';
import { UsageLedger } from '@/lib/usage/ledger';
import { createUsageStore } from '@/lib/usage/store';
import { RedisRest } from './redis';
import { RunRegistry, type SharedStop } from './run-registry';
import { StatusBoard } from './status';

const LOGIN_WINDOW_MS = 15 * 60_000;
const STOP_KEEP_SECONDS = 900;

/** Everything the API routes share: one instance per server process. */
export interface Runtime {
  config: ServerConfig;
  policy: AccessPolicy;
  agents: AgentTeam;
  ledger: UsageLedger;
  runs: RunRegistry;
  sharedStop: SharedStop | null;
  status: StatusBoard;
  limiters: { runs: RateLimiter; login: RateLimiter; allLogins: RateLimiter };
}

function redisStop(redis: RedisRest): SharedStop {
  const key = (runId: string) => `diaz:stop:${runId}`;
  return {
    raise: (runId) => redis.command('SET', key(runId), '1', 'EX', String(STOP_KEEP_SECONDS)),
    isRaised: async (runId) => (await redis.command<number>('EXISTS', key(runId))) === 1,
  };
}

function createRuntime(): Runtime {
  const config = readServerConfig();
  const agents = createAgents(config);
  const sharedStop = config.usage.kind === 'redis' && config.usage.redis ? redisStop(new RedisRest(config.usage.redis)) : null;
  if (process.env.NODE_ENV !== 'test') {
    logInfo(`${config.demo ? 'mode DEMO, tidak ada AI yang dipanggil' : 'mode live'}; catatan biaya: ${config.usage.kind}`);
  }
  return {
    config,
    policy: accessPolicy(config),
    agents,
    ledger: new UsageLedger(createUsageStore(config), config),
    runs: new RunRegistry({ sharedStop }),
    sharedStop,
    status: new StatusBoard(agents, config),
    limiters: {
      runs: new RateLimiter({ limit: config.rateLimit.runsPerMinute, windowMs: 60_000 }),
      login: new RateLimiter({ limit: 5, windowMs: LOGIN_WINDOW_MS }),
      // Addresses can be faked without a trusted proxy in front, so all guesses together are limited too.
      allLogins: new RateLimiter({ limit: 100, windowMs: LOGIN_WINDOW_MS }),
    },
  };
}

const KEY = Symbol.for('diaz.runtime');

/** Kept on globalThis, because Next.js may load a module more than once in the same process. */
export function getRuntime(): Runtime {
  const scope = globalThis as { [KEY]?: Runtime };
  return (scope[KEY] ??= createRuntime());
}
