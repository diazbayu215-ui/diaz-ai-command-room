import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Speaks the wire format of the Claude Messages API and the Gemini Interactions API, so the
 * official SDKs can be tested end to end without credentials or cost. The stream formats were
 * recorded from the SDK type definitions; this is not a substitute for a live test.
 */
export const CLAUDE_KEY = 'sk-ant-emulator-0123456789';
export const GEMINI_KEY = 'AIzaEmulator0123456789abcdefghijk';

// The shape differs per provider and step; every test picks the fields it is about.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type WireBody = Record<string, any>;

export interface EmulatedCall {
  agent: 'claude' | 'gemini';
  model: string;
  /** Everything the model would read as text, system prompt first. */
  prompt: string;
  body: WireBody;
  headers: IncomingHttpHeaders;
  at: number;
  /** Set when the client hung up before the answer was complete. */
  aborted: boolean;
}

export interface EmulatedReply {
  /** Answer; an array is streamed chunk by chunk. */
  text?: string | string[];
  /** Thinking titles (Claude) or thought summaries (Gemini). */
  thoughts?: string[];
  queries?: string[];
  sources?: { title: string; url: string }[];
  searchSuggestions?: string;
  /** Wait before the first byte. */
  delayMs?: number;
  /** Wait before every chunk of text. */
  chunkDelayMs?: number;
  /** An HTTP error instead of an answer. Gemini wraps some of them in a list. */
  failure?: { status: number; type?: string; message?: string; headers?: Record<string, string>; inList?: boolean };
  /** Trouble after all chunks were sent. */
  streamFailure?: 'disconnect' | 'disconnect-at-once' | { type: string; message: string };
  /** Accept the request and never answer. */
  hang?: boolean;
  /** Claude stop_reason or Gemini status. */
  stop?: string;
  usage?: { input?: number; cached?: number; cacheWrite?: number; output?: number; reasoning?: number; searches?: number };
  /** Claude only: another model took over after a refusal. */
  servedBy?: string;
}

export type Responder = (call: EmulatedCall) => EmulatedReply | Promise<EmulatedReply>;

export interface ProviderEmulator {
  url: string;
  calls: EmulatedCall[];
  /** Models that were looked up, which is free of charge. */
  lookups: string[];
  respond(agent: 'claude' | 'gemini', responder: Responder): void;
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join('\n');
  if (value && typeof value === 'object') {
    const { text, content } = value as { text?: unknown; content?: unknown };
    return textOf(text ?? content);
  }
  return '';
}

function sse(response: ServerResponse, event: string, data: unknown): void {
  response.write(`event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`);
}

function json(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  response.writeHead(status, { 'content-type': 'application/json', ...headers });
  response.end(JSON.stringify(body));
}

const chunksOf = (reply: EmulatedReply): string[] =>
  reply.text === undefined ? [] : Array.isArray(reply.text) ? reply.text : [reply.text];

async function answerClaude(call: EmulatedCall, reply: EmulatedReply, response: ServerResponse): Promise<void> {
  if (reply.failure) {
    const { status, type = 'api_error', message = 'emulated failure', headers } = reply.failure;
    return json(response, status, { type: 'error', error: { type, message } }, { 'request-id': 'req_emulated', ...headers });
  }
  const { input = 100, cached = 0, cacheWrite = 0, output = 50, reasoning = 0 } = reply.usage ?? {};
  const counts = { input_tokens: input, cache_read_input_tokens: cached, cache_creation_input_tokens: cacheWrite };
  response.writeHead(200, { 'content-type': 'text/event-stream', 'request-id': 'req_emulated' });
  if (reply.streamFailure === 'disconnect-at-once') {
    response.flushHeaders();
    return hangUp(response);
  }
  const send = (type: string, data: Record<string, unknown> = {}) => sse(response, type, { type, ...data });
  send('message_start', {
    message: {
      id: 'msg_emulated',
      type: 'message',
      role: 'assistant',
      model: call.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { ...counts, output_tokens: 1 },
    },
  });
  let index = 0;
  if (reply.thoughts?.length) {
    send('content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } });
    for (const title of reply.thoughts) {
      send('content_block_delta', { index, delta: { type: 'thinking_delta', thinking: '' } });
      send('content_block_delta', { index, delta: { type: 'thinking_delta', thinking: `${title}\n` } });
      if (reply.chunkDelayMs) await sleep(reply.chunkDelayMs);
    }
    send('content_block_delta', { index, delta: { type: 'signature_delta', signature: 'c2ln' } });
    send('content_block_stop', { index });
    index += 1;
  }
  if (reply.servedBy) {
    const block = { type: 'fallback', from: { model: call.model }, to: { model: reply.servedBy }, trigger: { type: 'refusal', category: 'cyber' } };
    send('content_block_start', { index, content_block: block });
    send('content_block_stop', { index });
    index += 1;
  }
  const chunks = chunksOf(reply);
  if (chunks.length > 0) {
    send('content_block_start', { index, content_block: { type: 'text', text: '' } });
    for (const text of chunks) {
      if (reply.chunkDelayMs) await sleep(reply.chunkDelayMs);
      if (call.aborted) return;
      send('content_block_delta', { index, delta: { type: 'text_delta', text } });
    }
  }
  if (reply.streamFailure === 'disconnect') return hangUp(response);
  if (reply.streamFailure) {
    send('error', { error: reply.streamFailure });
    return void response.end();
  }
  if (chunks.length > 0) send('content_block_stop', { index });
  const attempt = (type: string, model: string) => ({ type, model, ...counts, output_tokens: output, cache_creation: null });
  send('message_delta', {
    delta: {
      stop_reason: reply.stop ?? 'end_turn',
      stop_sequence: null,
      stop_details: reply.stop === 'refusal' ? { type: 'refusal', category: 'cyber', explanation: null } : null,
    },
    usage: {
      ...counts,
      output_tokens: output,
      output_tokens_details: { thinking_tokens: reasoning },
      iterations: reply.servedBy
        ? [attempt('message', call.model), attempt('fallback_message', reply.servedBy)]
        : [attempt('message', call.model)],
    },
  });
  send('message_stop');
  response.end();
}

/** Node holds writes back until the next tick, so wait before cutting the line or nothing would arrive. */
async function hangUp(response: ServerResponse): Promise<void> {
  await sleep(10);
  response.destroy();
}

async function answerGemini(call: EmulatedCall, reply: EmulatedReply, response: ServerResponse): Promise<void> {
  if (reply.failure) {
    const { status, type = 'internal', message = 'emulated failure', headers, inList } = reply.failure;
    const body = { error: { code: type, message } };
    return json(response, status, inList ? [body] : body, headers);
  }
  const { input = 100, cached = 0, output = 50, reasoning = 0, searches } = reply.usage ?? {};
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  if (reply.streamFailure === 'disconnect-at-once') {
    response.flushHeaders();
    return hangUp(response);
  }
  const send = (event_type: string, data: Record<string, unknown> = {}) => sse(response, event_type, { event_type, ...data });
  let index = 0;
  const step = (type: string, deltas: unknown[]) => {
    send('step.start', { index, step: { type } });
    for (const delta of deltas) send('step.delta', { index, delta });
    send('step.stop', { index });
    index += 1;
  };
  send('interaction.created', { interaction: { id: 'int_emulated', status: 'in_progress', model: call.model } });
  for (const thought of reply.thoughts ?? []) {
    step('thought', [{ type: 'thought_summary', content: { type: 'text', text: thought } }, { type: 'thought_signature', signature: 'c2ln' }]);
    if (reply.chunkDelayMs) await sleep(reply.chunkDelayMs);
  }
  if (reply.queries?.length) {
    step('google_search_call', [{ type: 'google_search_call', arguments: { queries: reply.queries } }]);
    step('google_search_result', [{ type: 'google_search_result', result: [{ search_suggestions: reply.searchSuggestions }] }]);
  }
  const chunks = chunksOf(reply);
  if (chunks.length > 0) {
    send('step.start', { index, step: { type: 'model_output' } });
    for (const text of chunks) {
      if (reply.chunkDelayMs) await sleep(reply.chunkDelayMs);
      if (call.aborted) return;
      send('step.delta', { index, delta: { type: 'text', text } });
    }
    if (reply.sources?.length) {
      const annotations = reply.sources.map((source) => ({ type: 'url_citation', ...source, start_index: 0, end_index: 1 }));
      send('step.delta', { index, delta: { type: 'text_annotation_delta', annotations } });
    }
  }
  if (reply.streamFailure === 'disconnect') return hangUp(response);
  if (reply.streamFailure) {
    send('error', { error: { code: reply.streamFailure.type, message: reply.streamFailure.message } });
    return void response.end();
  }
  if (chunks.length > 0) send('step.stop', { index });
  send('interaction.completed', {
    interaction: {
      id: 'int_emulated',
      status: reply.stop ?? 'completed',
      model: call.model,
      usage: {
        total_input_tokens: input + cached,
        total_cached_tokens: cached,
        total_output_tokens: output,
        total_thought_tokens: reasoning,
        total_tokens: input + cached + output + reasoning,
        grounding_tool_count: searches === undefined ? undefined : [{ type: 'google_search', count: searches }],
      },
    },
  });
  sse(response, 'done', '[DONE]');
  response.end();
}

export async function startProviderEmulator(
  options: { claude?: Responder; gemini?: Responder; port?: number } = {},
): Promise<ProviderEmulator> {
  const calls: EmulatedCall[] = [];
  const lookups: string[] = [];
  const responders: Record<'claude' | 'gemini', Responder> = {
    claude: options.claude ?? (() => ({ text: 'Jawaban Claude.' })),
    gemini: options.gemini ?? (() => ({ text: 'Jawaban Gemini.' })),
  };

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const path = (request.url ?? '').split('?')[0]!;
      // Lets tests in another process see what the providers received.
      if (path === '/calls') return json(response, 200, calls);
      const agent = path.startsWith('/v1/interactions') || request.headers['x-goog-api-key'] ? 'gemini' : 'claude';
      const authorized =
        agent === 'gemini'
          ? request.headers['x-goog-api-key'] === GEMINI_KEY
          : request.headers.authorization === `Bearer ${CLAUDE_KEY}` || request.headers['x-api-key'] === CLAUDE_KEY;
      if (!authorized) {
        if (agent === 'claude') return json(response, 401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
        // As the real API answers: in a list, unless a model is looked up.
        const body = { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } };
        return json(response, 400, request.method === 'GET' ? body : [body]);
      }

      const lookup = /^\/v1(?:beta)?\/models\/(.+)$/.exec(path);
      if (request.method === 'GET' && lookup) {
        const id = decodeURIComponent(lookup[1]!);
        lookups.push(id);
        if (id.includes('tidak-ada')) {
          return agent === 'gemini'
            ? json(response, 404, { error: { code: 404, status: 'NOT_FOUND', message: `models/${id} is not found` } })
            : json(response, 404, { type: 'error', error: { type: 'not_found_error', message: `model: ${id}` } });
        }
        return agent === 'gemini'
          ? json(response, 200, { name: `models/${id}`, displayName: id })
          : json(response, 200, { type: 'model', id, display_name: id, created_at: '2026-01-01T00:00:00Z' });
      }

      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as WireBody;
      const call: EmulatedCall = {
        agent,
        model: String(body.model),
        prompt: [textOf(body.system ?? body.system_instruction), textOf(body.messages ?? body.input)].join('\n'),
        body,
        headers: request.headers,
        at: Date.now(),
        aborted: false,
      };
      calls.push(call);
      response.on('close', () => {
        call.aborted = !response.writableFinished;
      });
      void (async () => {
        const reply = await responders[agent](call);
        if (reply.hang) return;
        if (reply.delayMs) await sleep(reply.delayMs);
        if (call.aborted) return;
        await (agent === 'claude' ? answerClaude : answerGemini)(call, reply, response);
      })().catch((error: unknown) => json(response, 500, { error: { message: String(error) } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    lookups,
    respond: (agent, responder) => {
      responders[agent] = responder;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
