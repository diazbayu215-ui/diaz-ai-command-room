// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepOnDevice } from '@/lib/client/install';

afterEach(() => vi.unstubAllGlobals());

describe('keepOnDevice', () => {
  it('asks to keep the conversations and to open without a connection', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    const register = vi.fn().mockResolvedValue({});
    vi.stubGlobal('navigator', { storage: { persist }, serviceWorker: { register } });
    await keepOnDevice({ offline: false });
    expect(persist).toHaveBeenCalledTimes(1);
    expect(register).not.toHaveBeenCalled();
    await keepOnDevice({ offline: true });
    expect(register).toHaveBeenCalledWith('/sw.js');
  });

  it('lets the room go on where the browser refuses both, as in a private window', async () => {
    const refuse = () => Promise.reject(new Error('refused'));
    vi.stubGlobal('navigator', { storage: { persist: refuse }, serviceWorker: { register: refuse } });
    await expect(keepOnDevice({ offline: true })).resolves.toBeUndefined();
  });

  it('does nothing where the browser has neither, as on a page without https', async () => {
    vi.stubGlobal('navigator', {});
    await expect(keepOnDevice({ offline: true })).resolves.toBeUndefined();
  });
});
