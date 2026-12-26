import 'server-only';
import type { LiveRun } from './run-registry';

/** Mobile networks and proxies drop connections that stay silent for long. */
const HEARTBEAT_MS = 15_000;

/** Server-sent events of one run, starting after event number `after`. Closing the stream does not stop the run. */
export function eventStream(run: LiveRun, after: number): Response {
  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let leave = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      // A first byte right away makes buffering proxies pass the response on.
      send(': open\n\n');
      heartbeat = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
      leave = run.subscribe(after, {
        event: (event) => send(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`),
        end: () => {
          clearInterval(heartbeat);
          controller.close();
        },
      });
    },
    cancel() {
      clearInterval(heartbeat);
      leave();
    },
  });
  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      // nginx would otherwise collect the whole answer before sending it.
      'x-accel-buffering': 'no',
    },
  });
}
