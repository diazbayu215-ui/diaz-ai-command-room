import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaudeAgent } from '@/lib/agents/claude';
import { GeminiAgent } from '@/lib/agents/gemini';
import { isProviderError, type AgentProvider } from '@/lib/agents/provider';
import { CLAUDE_KEY, GEMINI_KEY, startProviderEmulator, type EmulatedReply, type ProviderEmulator } from '@tests/emulator/provider-emulator';

setFlagsFromString('--expose_gc');
const collectGarbage = runInNewContext('gc') as () => void;

/** What Node.js does by itself, many times, during a long answer. */
async function cleanUpMemory(): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    collectGarbage();
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/**
 * Next.js folds the options of `fetch(request, options)` into a new Request. Node.js 22 and 24 forget
 * the signal of such a Request as soon as they clean up their memory.
 */
const plainFetch = globalThis.fetch;
const fetchOfNextJs: typeof fetch = (input, init) => (input instanceof Request ? plainFetch(new Request(input, init)) : plainFetch(input, init));

let emulator: ProviderEmulator;
beforeAll(async () => {
  vi.stubGlobal('fetch', fetchOfNextJs);
  emulator = await startProviderEmulator();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await emulator.close();
});
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => void emulator.calls.splice(0));

const AGENTS: Record<'claude' | 'gemini', () => AgentProvider> = {
  claude: () => new ClaudeAgent({ apiKey: CLAUDE_KEY, baseUrl: emulator.url, refusalFallback: () => true }),
  gemini: () => new GeminiAgent({ apiKey: GEMINI_KEY, baseUrl: emulator.url }),
};

/** All of them go on for much longer than a test waits. */
const REPLIES: [string, EmulatedReply][] = [
  ['writing', { text: Array.from({ length: 200 }, () => 'kata '), chunkDelayMs: 20 }],
  ['thinking without a word', { thoughts: ['**Menimbang data**'], text: 'Selesai.', chunkDelayMs: 3_000 }],
  ['not answering at all', { hang: true }],
];

/** The provider is full and asks to come back later; both SDKs then wait before they try again. */
const BUSY: EmulatedReply = { failure: { status: 503, message: 'overloaded', headers: { 'retry-after': '20' } } };

describe.each(['claude', 'gemini'] as const)('interrupting %s after Node.js cleaned up its memory', (name) => {
  /** Starts a call, cleans up in the middle of it, and tells how it ended. */
  async function interrupted(reply: EmulatedReply, { timeoutMs, stop }: { timeoutMs: number; stop: AbortController }) {
    emulator.respond(name, () => reply);
    let signsOfLife = 0;
    const running = AGENTS[name]()
      .run({
        step: name === 'claude' ? 'claude.analysis' : 'gemini.analysis',
        model: name === 'claude' ? 'claude-opus-5-6' : 'gemini-helium',
        system: 'Kamu anggota tim.',
        parts: [{ type: 'text', text: 'Kurangi cacat orange peel.' }],
        effort: 'medium',
        maxOutputTokens: 16_000,
        signal: stop.signal,
        timeoutMs,
        onText: () => void (signsOfLife += 1),
        onActivity: () => void (signsOfLife += 1),
      })
      .then(
        () => 'answered to the end',
        (error: unknown) => (isProviderError(error) ? error.safe.code : String(error)),
      );
    await vi.waitFor(() => expect(reply.text ? signsOfLife : emulator.calls.length).toBeGreaterThan(0));
    await cleanUpMemory();
    return running;
  }

  it.each(REPLIES)('Stop still ends the call and hangs up on the API: %s', async (_state, reply) => {
    const stop = new AbortController();
    const ending = interrupted(reply, { timeoutMs: 60_000, stop });
    await vi.waitFor(() => expect(emulator.calls).toHaveLength(1));
    setTimeout(() => stop.abort(), 200);
    expect(await ending).toBe('STOPPED');
    await vi.waitFor(() => expect(emulator.calls[0]!.aborted).toBe(true));
  });

  it.each(REPLIES)('the time limit still ends the call and hangs up on the API: %s', async (_state, reply) => {
    expect(await interrupted(reply, { timeoutMs: 300, stop: new AbortController() })).toBe('TIMEOUT');
    await vi.waitFor(() => expect(emulator.calls[0]!.aborted).toBe(true));
  });

  it('Stop does not wait for the next try at a busy API', async () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 200);
    expect(await interrupted(BUSY, { timeoutMs: 60_000, stop })).toBe('STOPPED');
    expect(emulator.calls).toHaveLength(1);
  });

  it('the time limit does not wait for the next try at a busy API', async () => {
    expect(await interrupted(BUSY, { timeoutMs: 300, stop: new AbortController() })).toBe('TIMEOUT');
    expect(emulator.calls).toHaveLength(1);
  });
});
