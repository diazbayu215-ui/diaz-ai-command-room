import { describe, expect, it } from 'vitest';
import { ApiFailure } from '@/lib/client/api';
import { followRun, type Connection } from '@/lib/client/follow-run';
import type { SequencedEvent } from '@/types/run';

const delta = (seq: number): SequencedEvent => ({ type: 'step.delta', step: 'claude.answer', text: `${seq}`, seq });
const end = (seq: number): SequencedEvent => ({ type: 'run.finished', outcome: 'completed', collaboration: 'single', missing: [], costUsd: 0, at: '', seq });
const frame = (event: SequencedEvent) => `id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`;

/** A response whose body arrives in exactly these pieces and then ends, breaks or hangs. */
function response(pieces: string[], ending: 'close' | 'break' | 'hang' = 'close'): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(controller) {
        for (const piece of pieces) {
          controller.enqueue(encoder.encode(piece));
          await new Promise((resolve) => setTimeout(resolve, 1));
        }
        if (ending === 'close') controller.close();
        if (ending === 'break') controller.error(new TypeError('network error'));
      },
    }),
  );
}

async function follow(first: () => Promise<Response>, resumes: ((after: number) => Promise<Response>)[], signal = new AbortController().signal) {
  const seen: number[] = [];
  const connections: Connection[] = [];
  const asked: number[] = [];
  const result = await followRun({
    open: first,
    resume: (after) => {
      asked.push(after);
      const next = resumes.shift();
      if (!next) throw new Error('unexpected reconnect');
      return next(after);
    },
    after: 0,
    onEvent: (event) => seen.push(event.seq),
    onConnection: (state) => connections.push(state),
    signal,
    pause: async () => undefined,
    silenceMs: 60,
  });
  return { result, seen, asked, connections };
}

const gone = async (): Promise<Response> => {
  throw new ApiFailure({ code: 'RUN_NOT_FOUND', message: '', retryable: false }, 404);
};

describe('followRun', () => {
  it('reads events no matter how the network cuts them up', async () => {
    const text = `: open\n\n${frame(delta(1))}${frame(delta(2))}: ping\n\n${frame(end(3))}`;
    const pieces = text.match(/[\s\S]{1,7}/g)!;
    expect(await follow(async () => response(pieces), [])).toMatchObject({ result: 'finished', seen: [1, 2, 3], asked: [] });
  });

  it.each(['break', 'close', 'hang'] as const)('continues after the last event when the connection ends with "%s"', async (ending) => {
    const { result, seen, asked, connections } = await follow(
      async () => response([frame(delta(1)), frame(delta(2))], ending),
      [async () => response([frame(delta(3)), frame(end(4))])],
    );
    expect(result).toBe('finished');
    expect(seen).toEqual([1, 2, 3, 4]);
    expect(asked).toEqual([2]);
    expect(connections).toEqual(['live', 'reconnecting', 'live']);
  });

  it('keeps trying while the phone is offline', async () => {
    const offline = async (): Promise<Response> => {
      throw new TypeError('Failed to fetch');
    };
    const { result, asked } = await follow(async () => response([frame(delta(1))], 'break'), [offline, offline, async () => response([frame(end(2))])]);
    expect(result).toBe('finished');
    expect(asked).toEqual([1, 1, 1]);
  });

  it('asks whether the command arrived when even the first request broke', async () => {
    const broken = async (): Promise<Response> => {
      throw new TypeError('Failed to fetch');
    };
    expect(await follow(broken, [async () => response([frame(delta(1)), frame(end(2))])])).toMatchObject({ result: 'finished', seen: [1, 2] });
    expect((await follow(broken, [gone])).result).toBe('never_arrived');
  });

  it('gives up when the server no longer knows the run', async () => {
    expect((await follow(async () => response([frame(delta(1))], 'break'), [gone])).result).toBe('lost');
  });

  it('reports a hand-over', async () => {
    const yielded: SequencedEvent = { type: 'run.yielded', costUsd: 0, at: '', seq: 1 };
    expect((await follow(async () => response([frame(yielded)]), [])).result).toBe('yielded');
  });

  it('passes a refusal on instead of retrying it', async () => {
    const refused = async (): Promise<Response> => {
      throw new ApiFailure({ code: 'BUDGET_EXCEEDED', message: 'Batas tercapai.', retryable: false }, 402);
    };
    await expect(follow(refused, [])).rejects.toMatchObject({ safe: { code: 'BUDGET_EXCEEDED' } });
  });

  it('stops listening when the app closes the view', async () => {
    const controller = new AbortController();
    const following = follow(async () => response([frame(delta(1))], 'hang'), [], controller.signal);
    setTimeout(() => controller.abort(), 10);
    expect((await following).result).toBe('left');
  });
});
