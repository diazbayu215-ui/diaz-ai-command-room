import 'server-only';

interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  maxKeys?: number;
  clock?: () => number;
}

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Sliding-window limiter in the memory of one server process. On serverless hosts every
 * instance counts for itself, so the real limit there is "per instance".
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly clock: () => number;

  constructor(options: RateLimiterOptions) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.maxKeys = options.maxKeys ?? 10_000;
    this.clock = options.clock ?? Date.now;
  }

  get size(): number {
    return this.hits.size;
  }

  take(key: string): RateDecision {
    const now = this.clock();
    const recent = (this.hits.get(key) ?? []).filter((at) => at > now - this.windowMs);
    const oldest = recent[0];
    if (recent.length >= this.limit && oldest !== undefined) {
      this.hits.set(key, recent);
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1_000)) };
    }
    recent.push(now);
    // Re-inserting keeps the map ordered by last use, so the first key is the stalest one.
    this.hits.delete(key);
    this.hits.set(key, recent);
    if (this.hits.size > this.maxKeys) {
      const stalest = this.hits.keys().next().value;
      if (stalest !== undefined) this.hits.delete(stalest);
    }
    return { allowed: true };
  }

  reset(key: string): void {
    this.hits.delete(key);
  }
}
