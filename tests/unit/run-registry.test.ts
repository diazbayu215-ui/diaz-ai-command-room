import { describe, expect, it, vi } from 'vitest';
import { RunRegistry } from '@/lib/server/run-registry';
import type { RunEvent, SequencedEvent } from '@/types/run';

const delta = (text: string): RunEvent => ({ type: 'step.delta', step: 'claude.answer', text });

/** A run whose progress the test controls by hand. */
function manualRun(registry: RunRegistry, id = 'run-1') {
  let emit!: (event: RunEvent) => void;
  let finish!: () => void;
  let signal!: AbortSignal;
  const run = registry.start(id, (emitEvent, runSignal) => {
    emit = emitEvent;
    signal = runSignal;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  return { run, emit: (event: RunEvent) => emit(event), finish: () => finish(), signal: () => signal };
}

function listen(registry: RunRegistry, after = 0, id = 'run-1') {
  const heard: SequencedEvent[] = [];
  let ended = false;
  const leave = registry.get(id)!.subscribe(after, {
    event: (event) => heard.push(event),
    end: () => {
      ended = true;
    },
  });
  return { texts: () => heard.map((event) => (event.type === 'step.delta' ? event.text : event.type)), heard, ended: () => ended, leave };
}

describe('RunRegistry', () => {
  it('replays what a listener missed and then continues live', () => {
    const registry = new RunRegistry();
    const { emit } = manualRun(registry);
    emit(delta('a'));
    emit(delta('b'));
    const late = listen(registry, 1);
    emit(delta('c'));
    expect(late.texts()).toEqual(['b', 'c']);
    expect(late.heard.map((event) => event.seq)).toEqual([2, 3]);
  });

  it('keeps working when a listener leaves, so a phone can come back', async () => {
    const registry = new RunRegistry();
    const { emit, finish, run, signal } = manualRun(registry);
    const phone = listen(registry);
    emit(delta('a'));
    phone.leave();
    emit(delta('b'));
    expect(signal().aborted).toBe(false);
    finish();
    await run.finished;
    const back = listen(registry, 1);
    expect(back.texts()).toEqual(['b']);
    expect(back.ended()).toBe(true);
    expect(phone.texts()).toEqual(['a']);
  });

  it('stops a run on request and says what it found', async () => {
    const registry = new RunRegistry();
    const { finish, run, signal } = manualRun(registry);
    expect(registry.stop('nobody')).toBe('unknown');
    expect(registry.stop('run-1')).toBe('stopping');
    expect(signal().aborted).toBe(true);
    finish();
    await run.finished;
    expect(registry.stop('run-1')).toBe('finished');
  });

  it('counts only runs that are still working', async () => {
    const registry = new RunRegistry();
    const first = manualRun(registry, 'run-1');
    manualRun(registry, 'run-2');
    expect(registry.active).toBe(2);
    first.finish();
    await first.run.finished;
    expect(registry.active).toBe(1);
  });

  it('ends the stream even when a run crashes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const registry = new RunRegistry();
    const run = registry.start('run-1', async () => {
      throw new Error('boom');
    });
    const listener = listen(registry);
    await run.finished;
    expect(listener.ended()).toBe(true);
    expect(registry.active).toBe(0);
  });

  it('forgets finished runs after a while, and the oldest first when there are many', async () => {
    let now = 0;
    const registry = new RunRegistry({ keepMs: 1_000, maxFinished: 2, clock: () => now });
    for (const id of ['run-1', 'run-2', 'run-3']) {
      const { finish, run } = manualRun(registry, id);
      finish();
      await run.finished;
      now += 1;
    }
    manualRun(registry, 'working');
    expect(['run-1', 'run-2', 'run-3', 'working'].map((id) => Boolean(registry.get(id)))).toEqual([false, true, true, true]);
    now = 5_000;
    expect(['run-2', 'run-3', 'working'].map((id) => Boolean(registry.get(id)))).toEqual([false, false, true]);
  });

  it('can be stopped from another server instance through a shared signal', async () => {
    vi.useFakeTimers();
    try {
      const raised = new Set<string>();
      const shared = { raise: async (id: string) => void raised.add(id), isRaised: async (id: string) => raised.has(id) };
      const registry = new RunRegistry({ sharedStop: shared, pollMs: 100 });
      const { signal } = manualRun(registry);
      await vi.advanceTimersByTimeAsync(250);
      expect(signal().aborted).toBe(false);
      await shared.raise('run-1');
      await vi.advanceTimersByTimeAsync(150);
      expect(signal().aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
