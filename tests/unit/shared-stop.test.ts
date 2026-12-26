import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRuntime } from '@/lib/server/runtime';
import { startUpstash } from '@tests/emulator/upstash';

afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[Symbol.for('diaz.runtime')];
});

describe('Stop across server instances', () => {
  it('travels through Redis when Redis is configured', async () => {
    const redis = await startUpstash('rahasia-token');
    try {
      vi.stubEnv('UPSTASH_REDIS_REST_URL', redis.url);
      vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'rahasia-token');
      const { sharedStop } = getRuntime();
      expect(await sharedStop!.isRaised('run-1')).toBe(false);
      await sharedStop!.raise('run-1');
      expect(await sharedStop!.isRaised('run-1')).toBe(true);
      expect(await sharedStop!.isRaised('run-2')).toBe(false);
      // The signal cleans itself up.
      expect(redis.commands.find(([name]) => name === 'SET')).toEqual(['SET', 'diaz:stop:run-1', '1', 'EX', '900']);
    } finally {
      await redis.close();
    }
  });

  it('is not pretended without Redis', () => {
    vi.stubEnv('USAGE_STORE', 'memory');
    expect(getRuntime().sharedStop).toBeNull();
  });
});
