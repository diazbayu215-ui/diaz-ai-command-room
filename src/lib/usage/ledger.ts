import 'server-only';
import { randomUUID } from 'node:crypto';
import type { ServerConfig } from '@/config/env';
import { logError } from '@/lib/security/log';
import type { AgentId, RunMode } from '@/types/agents';
import type { UsageEntry, UsageReport } from '@/types/api';
import type { KnownSpending, UsageSnapshot } from '@/types/run';
import type { UsageStore } from './store';

export type NewUsageEntry = Omit<UsageEntry, 'id' | 'at' | 'day' | 'month'>;

export interface BudgetView {
  /** Personal limits; they can only be stricter than the server's. */
  limits?: { dailyUsd?: number; monthlyUsd?: number };
  /** What the browser remembers; it counts when it is more than the server knows. */
  known?: KnownSpending;
}

export interface Reservation {
  ok: true;
  release(): void;
}

export interface Refusal {
  ok: false;
  period: 'day' | 'month';
  /** What is still free after spending and other running jobs. */
  availableUsd: number;
  snapshot: UsageSnapshot;
}

const REPORT_DAYS = 14;
const REPORT_ENTRIES = 50;
/** Hides rounding noise such as 0.1 + 0.2. */
const EPSILON = 1e-9;

/**
 * Keeps spending under the limits. Before a run starts, its worst case is set aside; real
 * costs replace the reservation as they arrive, so parallel runs cannot overshoot together.
 */
export class UsageLedger {
  private readonly held = new Map<Reservation, number>();
  private readonly unsaved: UsageEntry[] = [];
  private writing: Promise<void> = Promise.resolve();
  private failing = false;
  /** Spending only the browser remembered, for example after a restart without a durable store. */
  private readonly recovered = new Map<string, number>();

  constructor(
    private readonly store: UsageStore,
    private readonly config: ServerConfig,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  get durable(): boolean {
    return this.store.durable && !this.failing;
  }

  private dayOf(date: Date): string {
    // The Canadian locale formats dates as YYYY-MM-DD.
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: this.config.budget.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  async record(values: NewUsageEntry, reservation?: Reservation): Promise<void> {
    const now = this.clock();
    const day = this.dayOf(now);
    if (reservation && this.held.has(reservation)) {
      this.held.set(reservation, Math.max(0, (this.held.get(reservation) ?? 0) - values.costUsd));
    }
    this.unsaved.push({ ...values, id: randomUUID(), at: now.toISOString(), day, month: day.slice(0, 7) });
    this.writing = this.writing.then(() => this.flush());
    await this.writing;
  }

  private async flush(): Promise<void> {
    for (let entry = this.unsaved[0]; entry; entry = this.unsaved[0]) {
      try {
        await this.store.append(entry);
        this.unsaved.shift();
        this.failing = false;
      } catch (error) {
        // The entry stays in memory, is still counted, and is written with the next one.
        this.failing = true;
        logError('usage store', error);
        return;
      }
    }
  }

  async snapshot(view: BudgetView = {}): Promise<UsageSnapshot> {
    const day = this.dayOf(this.clock());
    const month = day.slice(0, 7);
    const totals = await this.store.totals(month);
    let dayUsd = totals.days[day] ?? 0;
    let monthUsd = totals.monthUsd;
    if (this.failing) {
      for (const entry of this.unsaved) {
        if (entry.month === month) monthUsd += entry.costUsd;
        if (entry.day === day) dayUsd += entry.costUsd;
      }
    }
    dayUsd = this.withRecovered(day, dayUsd, view.known?.day === day ? view.known.dayUsd : 0);
    monthUsd = Math.max(dayUsd, this.withRecovered(month, monthUsd, view.known?.month === month ? view.known.monthUsd : 0));

    const dayLimitUsd = Math.min(this.config.budget.dailyUsd, view.limits?.dailyUsd ?? Infinity);
    const monthLimitUsd = Math.min(this.config.budget.monthlyUsd, view.limits?.monthlyUsd ?? Infinity);
    const share = (used: number, limit: number) => (limit > 0 ? used / limit : 1);
    const ratio = Math.max(share(dayUsd, dayLimitUsd), share(monthUsd, monthLimitUsd));
    return {
      day,
      month,
      dayUsd,
      monthUsd,
      dayLimitUsd,
      monthLimitUsd,
      ratio,
      level: ratio + EPSILON >= 1 ? 'exceeded' : ratio + EPSILON >= this.config.budget.warningRatio ? 'warning' : 'ok',
      durable: this.durable,
    };
  }

  /** Adds the part of a period that this server never saw, and remembers its size. */
  private withRecovered(period: string, usd: number, knownUsd: number): number {
    const total = usd + (this.recovered.get(period) ?? 0);
    if (knownUsd <= total + EPSILON) return total;
    this.recovered.set(period, knownUsd - usd);
    return knownUsd;
  }

  async reserve(maxUsd: number, view: BudgetView = {}): Promise<Reservation | Refusal> {
    const snapshot = await this.snapshot(view);
    // No await from here on: checking and reserving must happen in one go.
    const held = [...this.held.values()].reduce((sum, usd) => sum + usd, 0);
    const freeToday = snapshot.dayLimitUsd - snapshot.dayUsd - held;
    const freeThisMonth = snapshot.monthLimitUsd - snapshot.monthUsd - held;
    const availableUsd = Math.max(0, Math.min(freeToday, freeThisMonth));
    if (maxUsd > availableUsd + EPSILON) {
      return { ok: false, period: freeToday <= freeThisMonth ? 'day' : 'month', availableUsd, snapshot };
    }
    const reservation: Reservation = { ok: true, release: () => void this.held.delete(reservation) };
    this.held.set(reservation, maxUsd);
    return reservation;
  }

  async report(view: BudgetView = {}): Promise<UsageReport> {
    const snapshot = await this.snapshot(view);
    const days = lastDays(snapshot.day, REPORT_DAYS);
    const previousMonth = lastDays(`${snapshot.month}-01`, 2)[0]!.slice(0, 7);
    const thisMonth = await this.store.list(snapshot.month);
    const entries = [...(await this.store.list(previousMonth)), ...thisMonth, ...(this.failing ? this.unsaved : [])];

    const blank = () => ({ costUsd: 0, calls: 0, input: 0, output: 0, searches: 0 });
    const byAgent: UsageReport['byAgent'] = { claude: blank(), gemini: blank() };
    const byDay = new Map(days.map((day) => [day, { day, claudeUsd: 0, geminiUsd: 0 }]));
    for (const entry of entries) {
      if (entry.month === snapshot.month) {
        const agent = byAgent[entry.agent];
        agent.costUsd += entry.costUsd;
        agent.calls += 1;
        agent.input += entry.input + entry.cachedInput + entry.cacheWrite;
        agent.output += entry.output;
        agent.searches += entry.searches;
      }
      const day = byDay.get(entry.day);
      if (day) day[columnOf(entry.agent)] += entry.costUsd;
    }

    return {
      snapshot,
      byAgent,
      byDay: [...byDay.values()],
      recent: entries.slice(-REPORT_ENTRIES).reverse(),
      averages: averageCosts(entries),
    };
  }
}

function columnOf(agent: AgentId): 'claudeUsd' | 'geminiUsd' {
  return agent === 'claude' ? 'claudeUsd' : 'geminiUsd';
}

function lastDays(day: string, count: number): string[] {
  const end = Date.parse(`${day}T12:00:00Z`);
  return Array.from({ length: count }, (_, index) =>
    new Date(end - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10),
  );
}

/** Average cost of one finished command, all its attempts included. */
function averageCosts(entries: readonly UsageEntry[]): UsageReport['averages'] {
  const turns = new Map<string, { mode: RunMode; costUsd: number; finished: boolean }>();
  for (const entry of entries) {
    const turn = turns.get(entry.turnId) ?? { mode: entry.mode, costUsd: 0, finished: false };
    turn.costUsd += entry.costUsd;
    turn.finished ||= entry.step === 'claude.final' || entry.step.endsWith('.answer');
    turns.set(entry.turnId, turn);
  }
  const averages: UsageReport['averages'] = {};
  for (const mode of ['quick', 'single', 'team', 'deep'] as const) {
    const finished = [...turns.values()].filter((turn) => turn.finished && turn.mode === mode);
    if (finished.length > 0) {
      const total = finished.reduce((sum, turn) => sum + turn.costUsd, 0);
      averages[mode] = { costUsd: total / finished.length, runs: finished.length };
    }
  }
  return averages;
}
