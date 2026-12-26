import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GeminiAgent } from '@/lib/agents/gemini';
import { ProviderError, type ProviderRequest } from '@/lib/agents/provider';
import { GEMINI_KEY, startProviderEmulator, type ProviderEmulator } from '@tests/emulator/provider-emulator';

let emulator: ProviderEmulator;
beforeAll(async () => {
  emulator = await startProviderEmulator();
});
afterAll(() => emulator.close());
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => void emulator.calls.splice(0));

const agent = (options: Partial<ConstructorParameters<typeof GeminiAgent>[0]> = {}) =>
  new GeminiAgent({ apiKey: GEMINI_KEY, baseUrl: emulator.url, maxRetries: 0, ...options });

const request = (values: Partial<ProviderRequest> = {}): ProviderRequest => ({
  step: 'gemini.analysis',
  model: 'gemini-helium',
  system: 'Kamu Gemini, Independent Analyst.',
  parts: [{ type: 'text', text: 'Kurangi cacat orange peel.' }],
  effort: 'high',
  maxOutputTokens: 32_768,
  signal: new AbortController().signal,
  timeoutMs: 5_000,
  ...values,
});

async function failure(promise: Promise<unknown>): Promise<ProviderError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ProviderError) return error;
    throw error;
  }
  throw new Error('expected the call to fail');
}

describe('a successful call', () => {
  it('uses the Interactions API and does not let Google keep the conversation', async () => {
    await agent().run(request());
    const { body, headers } = emulator.calls[0]!;
    expect(body).toMatchObject({
      model: 'gemini-helium',
      system_instruction: 'Kamu Gemini, Independent Analyst.',
      store: false,
      stream: true,
      input: [{ type: 'user_input', content: [{ type: 'text', text: 'Kurangi cacat orange peel.' }] }],
      generation_config: { max_output_tokens: 32_768, thinking_level: 'high' },
    });
    expect(headers['x-goog-api-key']).toBe(GEMINI_KEY);
    expect(body.generation_config).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('tools');
  });

  it('streams the answer and counts reasoning as billed output', async () => {
    emulator.respond('gemini', () => ({
      text: ['Periksa ', 'tekanan udara.'],
      usage: { input: 800, cached: 200, output: 300, reasoning: 1_100 },
    }));
    const seen: string[] = [];
    const result = await agent().run(request({ onText: (text) => seen.push(text) }));
    expect(seen).toEqual(['Periksa ', 'tekanan udara.']);
    expect(result).toMatchObject({ text: 'Periksa tekanan udara.', model: 'gemini-helium', finish: 'complete' });
    expect(result.usage).toEqual([
      { model: 'gemini-helium', input: 800, cachedInput: 200, cacheWrite: 0, output: 1_400, reasoning: 1_100, searches: 0 },
    ]);
  });

  it('reports the headings of its thoughts, its searches and its writing as activity', async () => {
    emulator.respond('gemini', () => ({
      thoughts: ['**Memeriksa angka**\n\nSaya membandingkan data.', 'Tanpa judul'],
      queries: ['orange peel defect', 'viskositas cat'],
      text: 'Hasil.',
    }));
    const activity: unknown[] = [];
    await agent().run(request({ search: true, onActivity: (...parts) => activity.push(parts) }));
    expect(activity).toEqual([
      ['thinking', 'Memeriksa angka'],
      ['searching', 'orange peel defect, viskositas cat'],
      ['writing'],
    ]);
  });

  it('returns sources once each, the queries, and the suggestions Google wants shown', async () => {
    emulator.respond('gemini', () => ({
      queries: ['orange peel defect'],
      searchSuggestions: '<div>saran</div>',
      sources: [
        { title: 'contoh.com', url: 'https://contoh.com/a' },
        { title: 'contoh.com', url: 'https://contoh.com/a' },
        { title: 'lain.org', url: 'https://lain.org/b' },
      ],
      text: 'Menurut sumber.',
      usage: { searches: 2 },
    }));
    const result = await agent().run(request({ search: true }));
    expect(emulator.calls[0]!.body.tools).toEqual([{ type: 'google_search' }]);
    expect(result.sources).toEqual([
      { title: 'contoh.com', url: 'https://contoh.com/a' },
      { title: 'lain.org', url: 'https://lain.org/b' },
    ]);
    expect(result).toMatchObject({ searchQueries: ['orange peel defect'], searchSuggestions: '<div>saran</div>' });
    expect(result.usage[0]?.searches).toBe(2);
  });

  it('drops source links that are not web addresses', async () => {
    emulator.respond('gemini', () => ({ text: 'x', sources: [{ title: 'jahat', url: 'javascript:alert(1)' }] }));
    expect((await agent().run(request())).sources).toEqual([]);
  });

  it('counts the queries when Google sends no search count', async () => {
    emulator.respond('gemini', () => ({ text: 'x', queries: ['a', 'b', 'c'] }));
    expect((await agent().run(request({ search: true }))).usage[0]?.searches).toBe(3);
  });

  it('sends pictures, PDFs and text files as attachments', async () => {
    emulator.respond('gemini', () => ({ text: 'ok' }));
    await agent().run(
      request({
        parts: [
          { type: 'attachment', attachment: { kind: 'image', name: 'panel.jpg', mime: 'image/jpeg', data: 'aW1n' } },
          { type: 'attachment', attachment: { kind: 'pdf', name: 'sop.pdf', mime: 'application/pdf', data: 'cGRm' } },
          { type: 'attachment', attachment: { kind: 'text', name: 'data.csv', mime: 'text/csv', text: 'suhu,cacat' } },
        ],
      }),
    );
    const { content } = emulator.calls[0]!.body.input[0];
    expect(content[0]).toEqual({ type: 'image', data: 'aW1n', mime_type: 'image/jpeg' });
    expect(content[1]).toEqual({ type: 'document', data: 'cGRm', mime_type: 'application/pdf' });
    expect(content[2].text).toContain('suhu,cacat');
  });

  it('asks for JSON through a schema', async () => {
    emulator.respond('gemini', () => ({ text: '{}' }));
    const schema = { type: 'object', properties: {} };
    await agent().run(request({ jsonSchema: schema }));
    expect(emulator.calls[0]!.body.response_format).toEqual({ type: 'text', mime_type: 'application/json', schema });
  });
});

describe('variables of other tools', () => {
  it('cannot switch the client to another key, address or backend', async () => {
    vi.stubEnv('GOOGLE_API_KEY', 'kunci-alat-lain');
    vi.stubEnv('GOOGLE_GENAI_USE_VERTEXAI', 'true');
    vi.stubEnv('GOOGLE_GEMINI_BASE_URL', 'http://127.0.0.1:9');
    emulator.respond('gemini', () => ({ text: 'ok' }));
    await agent().run(request());
    expect(emulator.calls[0]!.headers['x-goog-api-key']).toBe(GEMINI_KEY);
  });
});

describe('search that is not available for the key', () => {
  it('is not asked for again on the next command', async () => {
    emulator.respond('gemini', (call) => (call.body.tools ? { failure: { status: 403 } } : { text: 'ok' }));
    const gemini = agent();
    await gemini.run(request({ search: true }));
    const second = await gemini.run(request({ search: true }));
    expect(emulator.calls.map((call) => Boolean(call.body.tools))).toEqual([true, false, false]);
    expect(second.notices.join(' ')).toMatch(/pencarian/i);
  });

  it('answers without search and says so', async () => {
    emulator.respond('gemini', (call) =>
      call.body.tools ? { failure: { status: 429, type: 'resource_exhausted', message: 'Quota exceeded, limit: 0' } } : { text: 'Tanpa pencarian.' },
    );
    const result = await agent().run(request({ search: true }));
    expect(result.text).toBe('Tanpa pencarian.');
    expect(result.notices.join(' ')).toMatch(/pencarian/i);
    expect(emulator.calls).toHaveLength(2);
  });

  it('still reports the real problem when the call fails without search too', async () => {
    emulator.respond('gemini', () => ({ failure: { status: 403, message: 'Permission denied' } }));
    expect((await failure(agent().run(request({ search: true })))).safe.code).toBe('AUTH_FAILED');
  });
});

describe('answers that are not complete', () => {
  it('marks an answer that ran into the token limit', async () => {
    emulator.respond('gemini', () => ({ text: 'Langkah pertama', stop: 'incomplete' }));
    expect(await agent().run(request())).toMatchObject({ text: 'Langkah pertama', finish: 'truncated' });
  });

  it('explains when all tokens went into thinking', async () => {
    emulator.respond('gemini', () => ({ stop: 'incomplete', usage: { output: 0, reasoning: 32_768 } }));
    const error = await failure(agent().run(request()));
    expect(error.safe.code).toBe('EMPTY_RESPONSE');
    expect(error.safe.message).toMatch(/maksimal token/i);
    expect(error.usage[0]?.output).toBe(32_768);
  });

  it('does not present a failed interaction as an answer', async () => {
    emulator.respond('gemini', () => ({ text: 'Sebagian', stop: 'failed' }));
    expect((await failure(agent().run(request()))).safe.code).toBe('PROVIDER_ERROR');
  });
});

describe.each([
  ['an object', false],
  ['a list', true],
])('refusals that arrive as %s', (_shape, inList) => {
  it.each([
    [400, 'API key not valid. Please pass a valid API key.', 'AUTH_FAILED', false],
    [400, 'Unknown field "x"', 'INVALID_REQUEST', false],
    [403, 'The caller does not have permission', 'AUTH_FAILED', false],
    [404, 'models/x is not found', 'MODEL_NOT_FOUND', false],
    [429, 'Quota exceeded for metric requests, limit: 10. Please retry in 21.4s.', 'RATE_LIMITED', true],
    [429, 'Quota exceeded for metric free_tier_requests, limit: 0', 'QUOTA_EXHAUSTED', false],
    [500, 'Internal error', 'PROVIDER_ERROR', true],
    [503, 'The model is overloaded', 'OVERLOADED', true],
  ])('turns HTTP %i "%s" into %s', async (status, message, code, retryable) => {
    emulator.respond('gemini', () => ({ failure: { status, message: `${message} ${GEMINI_KEY}`, inList } }));
    const error = await failure(agent().run(request()));
    expect(error.safe).toMatchObject({ code, retryable });
    expect(error.safe.message).toContain('Gemini');
    expect(error.safe.message).not.toContain(GEMINI_KEY);
    expect(error.usage).toEqual([]);
    expect(vi.mocked(console.error).mock.calls.join()).toContain(message);
  });

  it('reads the waiting time out of a quota message', async () => {
    emulator.respond('gemini', () => ({ failure: { status: 429, message: 'limit: 10. Please retry in 21.4s.', inList } }));
    expect((await failure(agent().run(request()))).safe.retryAfterSeconds).toBe(22);
  });
});

describe('provider errors', () => {
  it('tells a wrong key from a wrong request', async () => {
    expect((await failure(agent({ apiKey: 'AIza-salah' }).run(request()))).safe.code).toBe('AUTH_FAILED');
  });

  it('retries a short overload by itself', async () => {
    let attempt = 0;
    emulator.respond('gemini', () => (++attempt === 1 ? { failure: { status: 503 } } : { text: 'Berhasil' }));
    expect((await agent({ maxRetries: 2 }).run(request())).text).toBe('Berhasil');
    expect(attempt).toBe(2);
  });

  it.each([
    [{ type: 'unavailable', message: 'overloaded' }, 'OVERLOADED'],
    [{ type: 'resource_exhausted', message: 'quota' }, 'RATE_LIMITED'],
    [{ type: 'internal', message: 'boom' }, 'PROVIDER_ERROR'],
  ])('recognises trouble in the middle of the stream: %j', async (streamFailure, code) => {
    emulator.respond('gemini', () => ({ text: 'Setengah jawaban', streamFailure }));
    const error = await failure(agent().run(request()));
    expect(error.safe.code).toBe(code);
    expect(error.estimated).toBe(true);
    expect(error.usage[0]!.output).toBeGreaterThan(0);
  });

  it.each(['disconnect', 'disconnect-at-once'] as const)('reports a lost connection and counts the accepted prompt: %s', async (streamFailure) => {
    emulator.respond('gemini', () => ({ text: 'Setengah', streamFailure }));
    const error = await failure(agent().run(request()));
    expect(error.safe).toMatchObject({ code: 'NETWORK', retryable: true });
    expect(error.estimated).toBe(true);
    expect(error.usage[0]!.input).toBeGreaterThan(0);
  });

  it('counts nothing when the provider was never reached', async () => {
    const error = await failure(agent({ baseUrl: 'http://127.0.0.1:9' }).run(request()));
    expect(error.safe.code).toBe('NETWORK');
    expect(error.usage).toEqual([]);
  });

  it('gives up on an agent that does not answer in time', async () => {
    emulator.respond('gemini', () => ({ hang: true }));
    const started = Date.now();
    expect((await failure(agent().run(request({ timeoutMs: 150 })))).safe.code).toBe('TIMEOUT');
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('gives all tries of one call a single time limit', async () => {
    let tries = 0;
    emulator.respond('gemini', () => {
      tries += 1;
      return tries === 1 ? { delayMs: 800, failure: { status: 503, message: 'overloaded' } } : { hang: true };
    });
    const started = Date.now();
    const error = await failure(agent({ maxRetries: 2 }).run(request({ search: true, timeoutMs: 1_000 })));
    expect(error.safe.code).toBe('TIMEOUT');
    expect(tries).toBe(2);
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it('stops at once when Diaz presses Stop, and hangs up on the API', async () => {
    emulator.respond('gemini', () => ({ text: Array.from({ length: 100 }, () => 'kata '), chunkDelayMs: 20 }));
    const controller = new AbortController();
    const running = failure(agent().run(request({ signal: controller.signal, onText: () => controller.abort() })));
    expect((await running).safe.code).toBe('STOPPED');
    await vi.waitFor(() => expect(emulator.calls[0]!.aborted).toBe(true));
  });
});

describe('check', () => {
  it('confirms key and model without writing any text', async () => {
    await expect(agent().check('gemini-helium')).resolves.toBeUndefined();
    expect(emulator.calls).toHaveLength(0);
  });

  it('tells a wrong key from a wrong model', async () => {
    expect((await failure(agent({ apiKey: 'AIza-salah' }).check('gemini-helium'))).safe.code).toBe('AUTH_FAILED');
    expect((await failure(agent().check('gemini-tidak-ada'))).safe.code).toBe('MODEL_NOT_FOUND');
  });
});
