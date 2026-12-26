import type { SequencedEvent } from '@/types/run';
import { ApiFailure } from './api';

export type Connection = 'live' | 'reconnecting';

/**
 * - finished / yielded: the server said so.
 * - lost: the server no longer knows a run that was working.
 * - never_arrived: the very first request got lost on its way.
 * - left: the app stopped listening.
 */
export type FollowResult = 'finished' | 'yielded' | 'lost' | 'never_arrived' | 'left';

interface FollowOptions {
  open: () => Promise<Response>;
  resume: (after: number) => Promise<Response>;
  /** Last event already known, for picking up a run after the app was closed. */
  after: number;
  onEvent: (event: SequencedEvent) => void;
  onConnection: (state: Connection) => void;
  signal: AbortSignal;
  pause?: (attempt: number, signal: AbortSignal) => Promise<void>;
  /** The server sends a sign of life every 15 seconds; longer silence means a dead connection. */
  silenceMs?: number;
}

/** Follows a run to its end, however often the connection breaks on the way. */
export async function followRun(options: FollowOptions): Promise<FollowResult> {
  const { signal, pause = waitBeforeRetry, silenceMs = 40_000 } = options;
  let last = options.after;
  let reached = options.after > 0;
  let request = options.open;
  let connection: Connection | null = null;
  const show = (state: Connection) => {
    if (state !== connection) options.onConnection(state);
    connection = state;
  };

  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await request();
      reached = true;
      attempt = 0;
      show('live');
      for await (const event of readEvents(response, signal, silenceMs)) {
        last = event.seq;
        options.onEvent(event);
        if (event.type === 'run.finished') return 'finished';
        if (event.type === 'run.yielded') return 'yielded';
      }
    } catch (error) {
      if (signal.aborted) return 'left';
      if (error instanceof ApiFailure) {
        if (error.safe.code === 'RUN_NOT_FOUND') return reached ? 'lost' : 'never_arrived';
        throw error;
      }
      if (!(error instanceof ConnectionLost) && !(error instanceof TypeError)) throw error;
    }
    if (signal.aborted) return 'left';
    show('reconnecting');
    await pause(attempt, signal);
    if (signal.aborted) return 'left';
    request = () => options.resume(last);
  }
}

class ConnectionLost extends Error {}

/** Yields the events of one connection and returns or throws ConnectionLost when it breaks. */
async function* readEvents(response: Response, signal: AbortSignal, silenceMs: number): AsyncGenerator<SequencedEvent> {
  const reader = response.body?.getReader();
  if (!reader) throw new ConnectionLost();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const chunk = await readChunk(reader, signal, silenceMs);
      if (chunk.done) return;
      buffer += decoder.decode(chunk.value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        const data = /^data: (.*)$/m.exec(frame)?.[1];
        if (data) yield JSON.parse(data) as SequencedEvent;
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
  silenceMs: number,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  return new Promise((resolve, reject) => {
    const since = Date.now();
    const lost = () => finish(() => reject(new ConnectionLost()));
    // After the phone slept, timers are late but the clock is right.
    const awake = () => {
      if (document.visibilityState === 'visible' && Date.now() - since > silenceMs / 2) lost();
    };
    const timer = setTimeout(lost, silenceMs);
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', lost);
      globalThis.document?.removeEventListener('visibilitychange', awake);
      settle();
    };
    signal.addEventListener('abort', lost, { once: true });
    globalThis.document?.addEventListener('visibilitychange', awake);
    reader.read().then(
      (chunk) => finish(() => resolve(chunk)),
      () => lost(),
    );
  });
}

/** 1, 2, 4, 8 and then every 15 seconds, or at once when the phone is back online or in use again. */
function waitBeforeRetry(attempt: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      window.removeEventListener('online', done);
      document.removeEventListener('visibilitychange', done);
      resolve();
    };
    const timer = setTimeout(done, Math.min(15_000, 1_000 * 2 ** attempt));
    signal.addEventListener('abort', done, { once: true });
    window.addEventListener('online', done);
    document.addEventListener('visibilitychange', done);
  });
}
