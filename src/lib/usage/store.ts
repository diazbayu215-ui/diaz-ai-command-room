import 'server-only';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ServerConfig } from '@/config/env';
import { RedisRest } from '@/lib/server/redis';
import type { UsageEntry } from '@/types/api';

export interface MonthTotals {
  monthUsd: number;
  days: Record<string, number>;
}

/** Where spending is remembered. Months are stored separately and named "2026-12". */
export interface UsageStore {
  readonly kind: 'file' | 'redis' | 'memory';
  /** False when a server restart forgets the numbers. */
  readonly durable: boolean;
  append(entry: UsageEntry): Promise<void>;
  list(month: string): Promise<UsageEntry[]>;
  totals(month: string): Promise<MonthTotals>;
}

function sum(entries: readonly UsageEntry[]): MonthTotals {
  const totals: MonthTotals = { monthUsd: 0, days: {} };
  for (const entry of entries) {
    totals.monthUsd += entry.costUsd;
    totals.days[entry.day] = (totals.days[entry.day] ?? 0) + entry.costUsd;
  }
  return totals;
}

export class MemoryUsageStore implements UsageStore {
  readonly kind = 'memory';
  readonly durable = false;
  private readonly entries: UsageEntry[] = [];

  async append(entry: UsageEntry): Promise<void> {
    this.entries.push(entry);
  }

  async list(month: string): Promise<UsageEntry[]> {
    return this.entries.filter((entry) => entry.month === month);
  }

  async totals(month: string): Promise<MonthTotals> {
    return sum(await this.list(month));
  }
}

/** One JSON line per API call, one file per month. */
export class FileUsageStore implements UsageStore {
  readonly kind = 'file';
  readonly durable = true;

  constructor(private readonly directory: string) {}

  private path(month: string): string {
    return join(this.directory, `usage-${month}.jsonl`);
  }

  async append(entry: UsageEntry): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    // Line breaks on both sides, so a line torn by a crash never swallows its neighbours.
    await appendFile(this.path(entry.month), `\n${JSON.stringify(entry)}\n`, { mode: 0o600 });
  }

  async list(month: string): Promise<UsageEntry[]> {
    let content: string;
    try {
      content = await readFile(this.path(month), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const entries: UsageEntry[] = [];
    for (const line of content.split('\n')) {
      if (!line) continue;
      try {
        entries.push(JSON.parse(line) as UsageEntry);
      } catch {
        // A torn line: the call it described cannot be recovered.
      }
    }
    return entries;
  }

  async totals(month: string): Promise<MonthTotals> {
    return sum(await this.list(month));
  }
}

const REDIS_KEEP_SECONDS = 400 * 86_400;
const REDIS_LIST_LIMIT = 2_000;

/** Upstash-compatible REST Redis, for hosts without a lasting disk. Counters are atomic across instances. */
export class RedisUsageStore implements UsageStore {
  readonly kind = 'redis';
  readonly durable = true;

  private readonly redis: RedisRest;

  constructor(connection: { url: string; token: string }) {
    this.redis = new RedisRest(connection);
  }

  async append(entry: UsageEntry): Promise<void> {
    const listKey = `diaz:usage:${entry.month}`;
    const totalsKey = `diaz:usage-totals:${entry.month}`;
    await this.redis.pipeline([
      ['HINCRBYFLOAT', totalsKey, entry.day, String(entry.costUsd)],
      ['RPUSH', listKey, JSON.stringify(entry)],
      ['EXPIRE', totalsKey, String(REDIS_KEEP_SECONDS)],
      ['EXPIRE', listKey, String(REDIS_KEEP_SECONDS)],
    ]);
  }

  async list(month: string): Promise<UsageEntry[]> {
    const lines = await this.redis.command<string[]>('LRANGE', `diaz:usage:${month}`, String(-REDIS_LIST_LIMIT), '-1');
    return lines.map((line) => JSON.parse(line) as UsageEntry);
  }

  async totals(month: string): Promise<MonthTotals> {
    const flat = await this.redis.command<string[]>('HGETALL', `diaz:usage-totals:${month}`);
    const totals: MonthTotals = { monthUsd: 0, days: {} };
    for (let index = 0; index + 1 < flat.length; index += 2) {
      const usd = Number(flat[index + 1]);
      totals.days[flat[index]!] = usd;
      totals.monthUsd += usd;
    }
    return totals;
  }
}

export function createUsageStore(config: ServerConfig): UsageStore {
  switch (config.usage.kind) {
    case 'redis':
      if (!config.usage.redis) throw new Error('Redis connection is missing');
      return new RedisUsageStore(config.usage.redis);
    case 'file':
      return new FileUsageStore(config.usage.directory);
    case 'memory':
      return new MemoryUsageStore();
  }
}
