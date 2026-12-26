import { describe, expect, it } from 'vitest';
import { RateLimiter } from '@/lib/security/rate-limit';

describe('RateLimiter', () => {
  it('allows the limit, then blocks until the window has passed', () => {
    let now = 0;
    const limiter = new RateLimiter({ limit: 2, windowMs: 60_000, clock: () => now });
    expect(limiter.take('a').allowed).toBe(true);
    now = 10_000;
    expect(limiter.take('a').allowed).toBe(true);
    now = 20_000;
    expect(limiter.take('a')).toEqual({ allowed: false, retryAfterSeconds: 40 });
    now = 60_001;
    expect(limiter.take('a').allowed).toBe(true);
  });

  it('counts every client separately', () => {
    const limiter = new RateLimiter({ limit: 1, windowMs: 1_000, clock: () => 0 });
    expect(limiter.take('a').allowed).toBe(true);
    expect(limiter.take('b').allowed).toBe(true);
    expect(limiter.take('a').allowed).toBe(false);
  });

  it('forgets a client after a successful login', () => {
    const limiter = new RateLimiter({ limit: 1, windowMs: 1_000, clock: () => 0 });
    limiter.take('a');
    limiter.reset('a');
    expect(limiter.take('a').allowed).toBe(true);
  });

  it('does not grow without bound when many addresses knock', () => {
    const limiter = new RateLimiter({ limit: 1, windowMs: 60_000, clock: () => 0, maxKeys: 100 });
    for (let index = 0; index < 5_000; index += 1) limiter.take(`ip-${index}`);
    expect(limiter.size).toBeLessThanOrEqual(100);
  });
});
