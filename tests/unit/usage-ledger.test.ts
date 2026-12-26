import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readServerConfig } from '@/config/env';
import { UsageLedger, type NewUsageEntry } from '@/lib/usage/ledger';
import { FileUsageStore, MemoryUsageStore, RedisUsageStore, type UsageStore } from '@/lib/usage/store';
import { startUpstash } from '@tests/emulator/upstash';

const entry = (costUsd: number, values: Partial<NewUsageEntry> = {}): NewUsageEntry => ({
  turnId: 'turn-1',
  mode: 'team',
  step: 'claude.final',
  agent: 'claude',
  model: 'claude-opus-5-6',
  input: 100,
  cachedInput: 0,
  cacheWrite: 0,
  output: 50,
  reasoning: 0,
  searches: 0,
  priced: true,
  estimated: false,
  costUsd,
  ...values,
});

function ledgerWith(store: UsageStore, at = '2026-12-26T03:00:00Z', env: Record<string, string> = {}) {
  let now = new Date(at);
  const config = readServerConfig({ DAILY_BUDGET_USD: '5', MONTHLY_BUDGET_USD: '50', ...env });
  return { ledger: new UsageLedger(store, config, () => now), travel: (to: string) => (now = new Date(to)) };
}

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));

describe('budget days', () => {
  it('start at midnight in Jakarta, not at midnight UTC', async () => {
    const { ledger, travel } = ledgerWith(new MemoryUsageStore(), '2026-12-31T16:59:00Z'); // 23:59 in Jakarta
    await ledger.record(entry(1));
    travel('2026-12-31T17:01:00Z'); // 00:01 on 1 January in Jakarta
    await ledger.record(entry(0.25));
    expect(await ledger.snapshot()).toMatchObject({ day: '2027-01-01', month: '2027-01', dayUsd: 0.25, monthUsd: 0.25 });
  });
});

describe('limits', () => {
  it('refuse a run whose worst case does not fit, and accept one that just fits', async () => {
    const { ledger } = ledgerWith(new MemoryUsageStore());
    await ledger.record(entry(4));
    expect((await ledger.reserve(1.01)).ok).toBe(false);
    expect((await ledger.reserve(1)).ok).toBe(true);
  });

  it('are not overrun by two runs that start at the same moment', async () => {
    const { ledger } = ledgerWith(new MemoryUsageStore());
    const results = await Promise.all([ledger.reserve(3), ledger.reserve(3)]);
    expect(results.map((result) => result.ok)).toEqual([true, false]);
  });

  it('count real spending in place of the reservation, and release what was not needed', async () => {
    const { ledger } = ledgerWith(new MemoryUsageStore());
    const reservation = await ledger.reserve(3);
    if (!reservation.ok) throw new Error('expected a reservation');
    await ledger.record(entry(1), reservation);
    // 1 spent + 2 still reserved: exactly 2 are free.
    expect((await ledger.reserve(2.01)).ok).toBe(false);
    reservation.release();
    expect((await ledger.reserve(4)).ok).toBe(true);
  });

  it('can be lowered by the user but never raised above the server limit', async () => {
    const { ledger } = ledgerWith(new MemoryUsageStore());
    expect((await ledger.reserve(1, { limits: { dailyUsd: 0.5 } })).ok).toBe(false);
    expect((await ledger.reserve(6, { limits: { dailyUsd: 100, monthlyUsd: 1_000 } })).ok).toBe(false);
    expect(await ledger.snapshot({ limits: { dailyUsd: 100 } })).toMatchObject({ dayLimitUsd: 5 });
  });

  it('apply to the month as well', async () => {
    const { ledger, travel } = ledgerWith(new MemoryUsageStore(), '2026-12-01T03:00:00Z', { MONTHLY_BUDGET_USD: '6' });
    await ledger.record(entry(4.5));
    travel('2026-12-02T03:00:00Z');
    const result = await ledger.reserve(2);
    expect(result).toMatchObject({ ok: false, period: 'month' });
  });

  it('respect what the browser remembers when a restart made the server forget', async () => {
    const { ledger } = ledgerWith(new MemoryUsageStore());
    const known = { day: '2026-12-26', dayUsd: 3, month: '2026-12', monthUsd: 7 };
    expect((await ledger.reserve(2.5, { known })).ok).toBe(false);
    await ledger.record(entry(0.5));
    // The browser still sends its old number while the next run starts.
    expect(await ledger.snapshot({ known })).toMatchObject({ dayUsd: 3.5, monthUsd: 7.5 });
  });

  it('ignore what the browser remembers about another day', async () => {
    const { ledger } = ledgerWith(new MemoryUsageStore());
    const known = { day: '2026-12-25', dayUsd: 4.9, month: '2026-12', monthUsd: 4.9 };
    expect(await ledger.snapshot({ known })).toMatchObject({ dayUsd: 0, monthUsd: 4.9 });
  });
});

describe('warnings', () => {
  it('appear at 80% and turn into "exceeded" at the limit', async () => {
    const { ledger } = ledgerWith(new MemoryUsageStore());
    await ledger.record(entry(3.9));
    expect((await ledger.snapshot()).level).toBe('ok');
    await ledger.record(entry(0.1));
    expect(await ledger.snapshot()).toMatchObject({ level: 'warning', ratio: 0.8 });
    await ledger.record(entry(1));
    expect((await ledger.snapshot()).level).toBe('exceeded');
  });
});

describe('a broken store', () => {
  it('still counts what this process spent and stops calling itself durable', async () => {
    const memory = new MemoryUsageStore();
    const broken: UsageStore = {
      kind: 'file',
      durable: true,
      append: () => Promise.reject(new Error('disk full')),
      list: (month) => memory.list(month),
      totals: (month) => memory.totals(month),
    };
    const { ledger } = ledgerWith(broken);
    await ledger.record(entry(4.5));
    expect(await ledger.snapshot()).toMatchObject({ dayUsd: 4.5, durable: false });
    expect((await ledger.reserve(1)).ok).toBe(false);
  });

  it('blocks new runs when spending cannot be read, because the limit could not be kept', async () => {
    const unreadable: UsageStore = {
      kind: 'redis',
      durable: true,
      append: () => Promise.resolve(),
      list: () => Promise.reject(new Error('down')),
      totals: () => Promise.reject(new Error('down')),
    };
    await expect(ledgerWith(unreadable).ledger.reserve(0.01)).rejects.toThrow();
  });
});

describe('report', () => {
  it('shows use per agent and per day, newest entries first, and the real average per mode', async () => {
    const { ledger, travel } = ledgerWith(new MemoryUsageStore(), '2026-12-25T03:00:00Z');
    await ledger.record(entry(0.2, { turnId: 'a', step: 'claude.analysis' }));
    await ledger.record(entry(0.1, { turnId: 'a', step: 'gemini.analysis', agent: 'gemini', model: 'gemini-helium', searches: 2 }));
    await ledger.record(entry(0.3, { turnId: 'a' }));
    travel('2026-12-26T03:00:00Z');
    await ledger.record(entry(1, { turnId: 'b' }));
    // A run that never reached its final answer would distort the average.
    await ledger.record(entry(9, { turnId: 'c', step: 'claude.analysis' }));
    const report = await ledger.report();
    expect(report.byAgent.gemini).toMatchObject({ costUsd: 0.1, calls: 1, searches: 2 });
    expect(report.byAgent.claude.calls).toBe(4);
    expect(report.byDay).toHaveLength(14);
    expect(report.byDay.at(-2)).toEqual({ day: '2026-12-25', claudeUsd: 0.5, geminiUsd: 0.1 });
    expect(report.recent[0]).toMatchObject({ turnId: 'c', costUsd: 9 });
    expect(report.averages.team).toEqual({ costUsd: 0.8, runs: 2 });
    expect(report.averages.deep).toBeUndefined();
  });

  it('includes days of the previous month', async () => {
    const { ledger, travel } = ledgerWith(new MemoryUsageStore(), '2026-11-30T03:00:00Z');
    await ledger.record(entry(0.7));
    travel('2026-12-02T03:00:00Z');
    expect((await ledger.report()).byDay.find((item) => item.day === '2026-11-30')?.claudeUsd).toBe(0.7);
  });
});

describe('FileUsageStore', () => {
  let directory = '';
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'diaz-usage-'));
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('remembers spending after a server restart', async () => {
    await ledgerWith(new FileUsageStore(directory)).ledger.record(entry(1.5));
    expect(await ledgerWith(new FileUsageStore(directory)).ledger.snapshot()).toMatchObject({ dayUsd: 1.5, durable: true });
  });

  it('survives a line that was cut off by a crash', async () => {
    const { ledger } = ledgerWith(new FileUsageStore(directory));
    await ledger.record(entry(1.5));
    await appendFile(join(directory, 'usage-2026-12.jsonl'), '{"id":"torn","costUsd":');
    await ledger.record(entry(0.5));
    expect((await ledger.snapshot()).dayUsd).toBe(2);
  });

  it('keeps every entry when many arrive at once', async () => {
    const { ledger } = ledgerWith(new FileUsageStore(directory));
    await Promise.all(Array.from({ length: 40 }, () => ledger.record(entry(0.01))));
    expect((await ledger.snapshot()).dayUsd).toBeCloseTo(0.4, 10);
  });
});

describe('RedisUsageStore', () => {
  it('shares spending between server instances over the Upstash REST API', async () => {
    const redis = await startUpstash('rahasia-token');
    try {
      const store = () => new RedisUsageStore({ url: redis.url, token: 'rahasia-token' });
      await ledgerWith(store()).ledger.record(entry(1.25));
      await ledgerWith(store()).ledger.record(entry(0.5));
      const other = ledgerWith(store()).ledger;
      expect(await other.snapshot()).toMatchObject({ dayUsd: 1.75, monthUsd: 1.75, durable: true });
      expect((await other.report()).recent).toHaveLength(2);
      expect((await other.reserve(3.5)).ok).toBe(false);
    } finally {
      await redis.close();
    }
  });

  it('reports a rejected token as an error without repeating the token', async () => {
    const redis = await startUpstash('benar');
    try {
      const failure = new RedisUsageStore({ url: redis.url, token: 'token-salah' }).totals('2026-12');
      await expect(failure).rejects.toThrow(/401/);
      await expect(failure).rejects.not.toThrow(/token-salah/);
    } finally {
      await redis.close();
    }
  });
});
