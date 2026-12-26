import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaudeAgent } from '@/lib/agents/claude';
import { ProviderError, type ProviderRequest } from '@/lib/agents/provider';
import { CLAUDE_KEY, startProviderEmulator, type ProviderEmulator } from '@tests/emulator/provider-emulator';

let emulator: ProviderEmulator;
beforeAll(async () => {
  emulator = await startProviderEmulator();
});
afterAll(() => emulator.close());
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => void emulator.calls.splice(0));

const agent = (options: Partial<ConstructorParameters<typeof ClaudeAgent>[0]> = {}) =>
  new ClaudeAgent({ apiKey: CLAUDE_KEY, baseUrl: emulator.url, maxRetries: 0, refusalFallback: () => true, ...options });

const request = (values: Partial<ProviderRequest> = {}): ProviderRequest => ({
  step: 'claude.analysis',
  model: 'claude-opus-5-6',
  system: 'Kamu Claude, Chief Architect.',
  parts: [{ type: 'text', text: 'Kurangi cacat orange peel.' }],
  effort: 'medium',
  maxOutputTokens: 16_000,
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
  it('sends the role, the command and the limits to the Messages API', async () => {
    await agent().run(request());
    const { body, headers } = emulator.calls[0]!;
    expect(body).toMatchObject({ model: 'claude-opus-5-6', max_tokens: 16_000, stream: true, output_config: { effort: 'medium' } });
    expect(body.system[0].text).toBe('Kamu Claude, Chief Architect.');
    expect(body.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'Kurangi cacat orange peel.' }] }]);
    expect(headers.authorization).toBe(`Bearer ${CLAUDE_KEY}`);
    expect(body).not.toHaveProperty('temperature');
  });

  it('streams the answer as it is written and reports the exact usage', async () => {
    emulator.respond('claude', () => ({
      text: ['Atur ', 'viskositas ', 'cat.'],
      usage: { input: 1_200, cached: 300, cacheWrite: 40, output: 900, reasoning: 650 },
    }));
    const seen: string[] = [];
    const result = await agent().run(request({ onText: (text) => seen.push(text) }));
    expect(seen).toEqual(['Atur ', 'viskositas ', 'cat.']);
    expect(result).toMatchObject({ text: 'Atur viskositas cat.', model: 'claude-opus-5-6', finish: 'complete', notices: [] });
    expect(result.usage).toEqual([
      { model: 'claude-opus-5-6', input: 1_200, cachedInput: 300, cacheWrite: 40, output: 900, reasoning: 650, searches: 0 },
    ]);
  });

  it('reports real activity: what it is thinking about, then writing', async () => {
    emulator.respond('claude', () => ({ thoughts: ['Memetakan penyebab', 'Menimbang biaya'], text: ['Mulai ', 'jawab'] }));
    const activity: unknown[] = [];
    await agent().run(request({ onActivity: (...parts) => activity.push(parts) }));
    expect(activity).toEqual([['thinking', 'Memetakan penyebab'], ['thinking', 'Menimbang biaya'], ['writing']]);
  });

  it('sends pictures, PDFs and text files as attachments', async () => {
    emulator.respond('claude', () => ({ text: 'ok' }));
    await agent().run(
      request({
        parts: [
          { type: 'attachment', attachment: { kind: 'image', name: 'panel.jpg', mime: 'image/jpeg', data: 'aW1n' } },
          { type: 'attachment', attachment: { kind: 'pdf', name: 'sop.pdf', mime: 'application/pdf', data: 'cGRm' } },
          { type: 'attachment', attachment: { kind: 'text', name: 'data.csv', mime: 'text/csv', text: 'suhu,cacat' } },
          { type: 'text', text: 'Periksa lampiran.', reusable: true },
        ],
      }),
    );
    const content = emulator.calls[0]!.body.messages[0].content;
    expect(content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'aW1n' } });
    expect(content[1]).toMatchObject({ type: 'document', title: 'sop.pdf', source: { media_type: 'application/pdf', data: 'cGRm' } });
    expect(content[2].text).toContain('data.csv');
    expect(content[2].text).toContain('suhu,cacat');
    expect(content[3]).toEqual({ type: 'text', text: 'Periksa lampiran.', cache_control: { type: 'ephemeral' } });
  });

  it('asks for JSON through a schema', async () => {
    emulator.respond('claude', () => ({ text: '{"goal":"x"}' }));
    const schema = { type: 'object', properties: { goal: { type: 'string' } }, required: ['goal'], additionalProperties: false };
    await agent().run(request({ jsonSchema: schema }));
    expect(emulator.calls[0]!.body.output_config.format).toEqual({ type: 'json_schema', schema });
  });

  it('ignores Anthropic variables that belong to other tools on the same machine', async () => {
    vi.stubEnv('ANTHROPIC_BASE_URL', 'http://127.0.0.1:9');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'token-milik-alat-lain');
    emulator.respond('claude', () => ({ text: 'ok' }));
    await agent().run(request());
    expect(emulator.calls[0]!.headers.authorization).toBe(`Bearer ${CLAUDE_KEY}`);
  });
});

describe('answers that are not complete', () => {
  it('marks an answer that ran into the token limit', async () => {
    emulator.respond('claude', () => ({ text: 'Langkah pertama', stop: 'max_tokens' }));
    expect(await agent().run(request())).toMatchObject({ text: 'Langkah pertama', finish: 'truncated' });
  });

  it('explains when all tokens went into thinking', async () => {
    emulator.respond('claude', () => ({ stop: 'max_tokens', usage: { output: 16_000, reasoning: 16_000 } }));
    const error = await failure(agent().run(request()));
    expect(error.safe).toMatchObject({ code: 'EMPTY_RESPONSE' });
    expect(error.safe.message).toMatch(/maksimal token/i);
    expect(error.usage[0]?.output).toBe(16_000);
    expect(error.estimated).toBe(false);
  });

  it('treats a refusal as a failure, not as an answer', async () => {
    emulator.respond('claude', () => ({ text: 'Sebagian', stop: 'refusal' }));
    expect((await failure(agent().run(request()))).safe).toMatchObject({ code: 'REFUSED', retryable: false });
  });

  it('says so when another Claude model took over, and bills both', async () => {
    emulator.respond('claude', () => ({ text: 'Jawaban', servedBy: 'claude-opus-4-8', usage: { input: 10, output: 20 } }));
    const result = await agent().run(request());
    expect(emulator.calls[0]!.body.fallbacks).toBe('default');
    expect(result.model).toBe('claude-opus-4-8');
    expect(result.usage.map((item) => item.model)).toEqual(['claude-opus-5-6', 'claude-opus-4-8']);
    expect(result.notices.join(' ')).toContain('claude-opus-4-8');
  });

  it('does not request a fallback for models that have none', async () => {
    emulator.respond('claude', () => ({ text: 'ok' }));
    await agent({ refusalFallback: () => false }).run(request({ model: 'claude-haiku-5-5' }));
    expect(emulator.calls[0]!.body).not.toHaveProperty('fallbacks');
    expect(emulator.calls[0]!.headers['anthropic-beta']).not.toContain('fallback');
  });
});

describe('provider errors', () => {
  it.each([
    [401, 'authentication_error', 'AUTH_FAILED', false],
    [402, 'billing_error', 'QUOTA_EXHAUSTED', false],
    [403, 'permission_error', 'AUTH_FAILED', false],
    [404, 'not_found_error', 'MODEL_NOT_FOUND', false],
    [413, 'request_too_large', 'TOO_LARGE', false],
    [400, 'invalid_request_error', 'INVALID_REQUEST', false],
    [429, 'rate_limit_error', 'RATE_LIMITED', true],
    [500, 'api_error', 'PROVIDER_ERROR', true],
    [529, 'overloaded_error', 'OVERLOADED', true],
  ])('turns HTTP %i %s into %s', async (status, type, code, retryable) => {
    emulator.respond('claude', () => ({ failure: { status, type, message: `internal detail ${CLAUDE_KEY}` } }));
    const error = await failure(agent().run(request()));
    expect(error.safe).toMatchObject({ code, retryable });
    expect(error.safe.message).toContain('Claude');
    expect(error.safe.message).not.toContain('internal detail');
    expect(error.usage).toEqual([]);
  });

  it('passes on how long to wait after a rate limit', async () => {
    emulator.respond('claude', () => ({ failure: { status: 429, type: 'rate_limit_error', headers: { 'retry-after': '17' } } }));
    expect((await failure(agent().run(request()))).safe.retryAfterSeconds).toBe(17);
  });

  it('retries a short overload by itself', async () => {
    let attempt = 0;
    emulator.respond('claude', () => (++attempt === 1 ? { failure: { status: 529, type: 'overloaded_error' } } : { text: 'Berhasil' }));
    expect((await agent({ maxRetries: 2 }).run(request())).text).toBe('Berhasil');
    expect(attempt).toBe(2);
  });

  it('recognises an overload that arrives in the middle of the stream and still counts the cost', async () => {
    emulator.respond('claude', () => ({
      text: 'Setengah jawaban',
      usage: { input: 700 },
      streamFailure: { type: 'overloaded_error', message: 'Overloaded' },
    }));
    const error = await failure(agent().run(request()));
    expect(error.safe).toMatchObject({ code: 'OVERLOADED', retryable: true });
    expect(error.estimated).toBe(true);
    expect(error.usage[0]).toMatchObject({ model: 'claude-opus-5-6', input: 700 });
    expect(error.usage[0]!.output).toBeGreaterThan(0);
  });

  it.each(['disconnect', 'disconnect-at-once'] as const)('reports a lost connection and counts the accepted prompt: %s', async (streamFailure) => {
    emulator.respond('claude', () => ({ text: 'Setengah', streamFailure }));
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
    emulator.respond('claude', () => ({ hang: true }));
    const started = Date.now();
    const error = await failure(agent().run(request({ timeoutMs: 150 })));
    expect(error.safe).toMatchObject({ code: 'TIMEOUT', retryable: true });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('stops at once when Diaz presses Stop, and hangs up on the API', async () => {
    emulator.respond('claude', () => ({ text: Array.from({ length: 100 }, () => 'kata '), chunkDelayMs: 20 }));
    const controller = new AbortController();
    const running = failure(agent().run(request({ signal: controller.signal, onText: () => controller.abort() })));
    expect((await running).safe.code).toBe('STOPPED');
    await vi.waitFor(() => expect(emulator.calls[0]!.aborted).toBe(true));
  });
});

describe('check', () => {
  it('confirms key and model without writing any text', async () => {
    await expect(agent().check('claude-opus-5-6')).resolves.toBeUndefined();
    expect(emulator.calls).toHaveLength(0);
  });

  it('tells a wrong key from a wrong model', async () => {
    expect((await failure(agent({ apiKey: 'sk-ant-salah' }).check('claude-opus-5-6'))).safe.code).toBe('AUTH_FAILED');
    expect((await failure(agent().check('claude-tidak-ada'))).safe.code).toBe('MODEL_NOT_FOUND');
  });
});
