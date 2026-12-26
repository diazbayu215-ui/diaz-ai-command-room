import 'server-only';
import { logError } from '@/lib/security/log';
import type { RunEvent, SequencedEvent } from '@/types/run';

type Execute = (emit: (event: RunEvent) => void, signal: AbortSignal) => Promise<void>;

interface Listener {
  event(event: SequencedEvent): void;
  end(): void;
}

/** A run and everything it reported so far. It does not depend on anybody listening. */
export class LiveRun {
  readonly finished: Promise<void>;
  finishedAt: number | null = null;
  private readonly events: SequencedEvent[] = [];
  private readonly listeners = new Set<Listener>();
  private readonly controller = new AbortController();

  constructor(
    readonly id: string,
    execute: Execute,
    private readonly clock: () => number,
  ) {
    this.finished = this.work(execute);
  }

  private async work(execute: Execute): Promise<void> {
    try {
      await execute((event) => this.push(event), this.controller.signal);
    } catch (error) {
      logError('run', error);
    }
    this.finishedAt = this.clock();
    for (const listener of this.listeners) listener.end();
    this.listeners.clear();
  }

  private push(event: RunEvent): void {
    const sequenced = { ...event, seq: this.events.length + 1 };
    this.events.push(sequenced);
    for (const listener of this.listeners) listener.event(sequenced);
  }

  stop(): void {
    this.controller.abort();
  }

  /** Repeats everything after event number `after`, then continues live. Returns a way to leave. */
  subscribe(after: number, listener: Listener): () => void {
    for (const event of this.events.slice(after)) listener.event(event);
    if (this.finishedAt !== null) {
      listener.end();
      return () => undefined;
    }
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}

/** Lets a Stop reach a run on another server instance. */
export interface SharedStop {
  raise(runId: string): Promise<unknown>;
  isRaised(runId: string): Promise<boolean>;
}

interface RegistryOptions {
  /** How long a finished run can still be fetched. */
  keepMs?: number;
  maxFinished?: number;
  sharedStop?: SharedStop | null;
  pollMs?: number;
  clock?: () => number;
}

export class RunRegistry {
  private readonly runs = new Map<string, LiveRun>();
  private readonly keepMs: number;
  private readonly maxFinished: number;
  private readonly sharedStop: SharedStop | null;
  private readonly pollMs: number;
  private readonly clock: () => number;

  constructor(options: RegistryOptions = {}) {
    this.keepMs = options.keepMs ?? 30 * 60_000;
    this.maxFinished = options.maxFinished ?? 50;
    this.sharedStop = options.sharedStop ?? null;
    this.pollMs = options.pollMs ?? 2_000;
    this.clock = options.clock ?? Date.now;
  }

  get active(): number {
    return [...this.runs.values()].filter((run) => run.finishedAt === null).length;
  }

  start(id: string, execute: Execute): LiveRun {
    this.prune();
    const run = new LiveRun(id, execute, this.clock);
    this.runs.set(id, run);
    if (this.sharedStop) this.watchSharedStop(run, this.sharedStop);
    return run;
  }

  get(id: string): LiveRun | null {
    this.prune();
    return this.runs.get(id) ?? null;
  }

  stop(id: string): 'stopping' | 'finished' | 'unknown' {
    const run = this.get(id);
    if (!run) return 'unknown';
    if (run.finishedAt !== null) return 'finished';
    run.stop();
    return 'stopping';
  }

  private prune(): void {
    const finished = [...this.runs.values()]
      .filter((run) => run.finishedAt !== null)
      .sort((left, right) => left.finishedAt! - right.finishedAt!);
    const surplus = finished.length - this.maxFinished;
    finished.forEach((run, index) => {
      if (index < surplus || this.clock() - run.finishedAt! > this.keepMs) this.runs.delete(run.id);
    });
  }

  private watchSharedStop(run: LiveRun, shared: SharedStop): void {
    let reported = false;
    const timer = setInterval(() => {
      shared.isRaised(run.id).then(
        (raised) => {
          if (raised) run.stop();
        },
        (error: unknown) => {
          if (!reported) logError('shared stop', error);
          reported = true;
        },
      );
    }, this.pollMs);
    timer.unref();
    void run.finished.then(() => clearInterval(timer));
  }
}
