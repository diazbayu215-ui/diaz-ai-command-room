import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readServerConfig, type ServerConfig } from '@/config/env';
import { createAgents } from '@/lib/agents';
import { prepareRun, type RunDeps } from '@/lib/orchestrator/engine';
import { UsageLedger } from '@/lib/usage/ledger';
import { MemoryUsageStore } from '@/lib/usage/store';
import type { ContextTurn, RunEvent, RunRequest, StepResult } from '@/types/run';
import { CLAUDE_KEY, GEMINI_KEY, startProviderEmulator, type EmulatedReply, type ProviderEmulator, type Responder } from '@tests/emulator/provider-emulator';
import { DISSENT_REPLY, ROOM_REPLIES, room, stepOf } from '@tests/emulator/room';

let emulator: ProviderEmulator;
beforeAll(async () => {
  emulator = await startProviderEmulator();
});
afterAll(() => emulator.close());
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  emulator.calls.splice(0);
  answer();
});

/** Scripts both providers at once; steps without an override answer normally. */
function answer(overrides: Record<string, EmulatedReply | Responder> = {}): void {
  emulator.respond('claude', room(overrides));
  emulator.respond('gemini', room(overrides));
}

function depsFor(env: Record<string, string> = {}): RunDeps & { config: ServerConfig } {
  const config = readServerConfig({
    ANTHROPIC_API_KEY: CLAUDE_KEY,
    GEMINI_API_KEY: GEMINI_KEY,
    CLAUDE_API_BASE_URL: emulator.url,
    GEMINI_API_BASE_URL: emulator.url,
    USAGE_STORE: 'memory',
    DAILY_BUDGET_USD: '50',
    MONTHLY_BUDGET_USD: '500',
    ...env,
  });
  return { config, agents: createAgents(config, { maxRetries: 0 }), ledger: new UsageLedger(new MemoryUsageStore(), config) };
}

function requestFor(config: ServerConfig, values: Partial<RunRequest> = {}): RunRequest {
  return {
    runId: 'run-1',
    threadId: 'thread-1',
    turnId: 'turn-1',
    command: 'Analisis cara mengurangi orange peel di lini painting.',
    mode: 'team',
    agent: 'auto',
    context: { turns: [], preferences: '', notes: [] },
    attachments: [],
    settings: {
      models: config.models,
      effort: 'auto',
      search: 'auto',
      maxOutputTokens: config.maxOutputTokens,
      instructions: { claude: '', gemini: '' },
    },
    prior: [],
    deepConfirmed: false,
    limits: {},
    clientUsage: { day: '', dayUsd: 0, month: '', monthUsd: 0 },
    ...values,
  };
}

async function run(values: Partial<RunRequest> = {}, options: { deps?: ReturnType<typeof depsFor>; signal?: AbortSignal; onEvent?: (event: RunEvent) => void } = {}) {
  const deps = options.deps ?? depsFor();
  const prepared = await prepareRun(requestFor(deps.config, values), deps);
  if (!prepared.ok) throw new Error(`refused: ${prepared.error.code}`);
  const events: RunEvent[] = [];
  await prepared.execute((event) => {
    events.push(event);
    options.onEvent?.(event);
  }, options.signal ?? new AbortController().signal);
  const of = <T extends RunEvent['type']>(type: T) => events.filter((event): event is Extract<RunEvent, { type: T }> => event.type === type);
  const results = new Map(of('step.completed').map((event) => [event.step, event.result]));
  return { events, of, results, finished: of('run.finished')[0]!, deps };
}

const steps = () => emulator.calls.map(stepOf);
const promptOf = (step: string) => emulator.calls.find((call) => stepOf(call) === step)!.prompt;

describe('TEAM', () => {
  it('lets both agents answer through their own API and Claude merge the results', async () => {
    const { finished, results } = await run();
    expect(steps()).toEqual(expect.arrayContaining(['brief', 'claude.analysis', 'gemini.analysis', 'claude.final']));
    expect(emulator.calls).toHaveLength(4);
    expect(emulator.calls.find((call) => stepOf(call) === 'gemini.analysis')!.agent).toBe('gemini');
    expect(promptOf('claude.final')).toContain('viskositas cat terlalu tinggi');
    expect(promptOf('claude.final')).toContain('Suhu booth belum tercatat');
    expect(results.get('claude.analysis')!.text).not.toBe(results.get('gemini.analysis')!.text);
    expect(finished).toMatchObject({ outcome: 'completed', collaboration: 'both', missing: [] });
  });

  it('starts both agents at the same time', async () => {
    // Each agent only answers once the other one has been called, so a sequential run would time out.
    let waiting: (() => void) | null = null;
    const meet = () =>
      new Promise<void>((resolve) => {
        if (!waiting) waiting = resolve;
        else {
          waiting();
          resolve();
        }
      });
    const answerTogether = async () => {
      await meet();
      return { text: 'Siap.' };
    };
    answer({ 'claude.analysis': answerTogether, 'gemini.analysis': answerTogether });
    expect((await run({}, { deps: depsFor({ STEP_TIMEOUT_SECONDS: '3' }) })).finished.outcome).toBe('completed');
  });

  it('gives both agents exactly the same command, context and brief', async () => {
    await run({
      context: {
        turns: [{ id: 't1', command: 'Pabrik kami di Bekasi', answer: 'Baik, dicatat.', at: '2026-12-26T01:00:00Z' }],
        preferences: 'Pakai satuan metrik',
        notes: ['Anggaran 50 juta'],
      },
    });
    const claude = emulator.calls.find((call) => stepOf(call) === 'claude.analysis')!.body.messages[0].content[0].text as string;
    const gemini = emulator.calls.find((call) => stepOf(call) === 'gemini.analysis')!.body.input[0].content[0].text as string;
    expect(claude).toBe(gemini);
    for (const part of ['orange peel', 'Pabrik kami di Bekasi', 'Pakai satuan metrik', 'Anggaran 50 juta', 'Rencana perbaikan bertahap']) {
      expect(claude).toContain(part);
    }
  });

  it('gives them different roles and the specialists chosen for this job', async () => {
    await run();
    expect(promptOf('claude.analysis')).toContain('Chief Architect dan Strategic Thinker');
    expect(promptOf('claude.analysis')).toContain('Bekerjalah sebagai Manufacturing Consultant');
    expect(promptOf('gemini.analysis')).toContain('Independent Analyst dan Critical Reviewer');
    expect(promptOf('gemini.analysis')).toContain('Bekerjalah sebagai Process Quality Analyst');
  });

  it('streams the final answer without the machine-readable part and reports the open disagreements', async () => {
    const { of, results } = await run();
    const streamed = of('step.delta').filter((event) => event.step === 'claude.final').map((event) => event.text).join('');
    const final = results.get('claude.final')!;
    expect(streamed).not.toContain('<<<');
    expect(streamed.trimEnd()).toBe(final.text);
    expect(final.text).toContain('**Langkah implementasi**');
    expect(final.dissent).toEqual(DISSENT_REPLY);
  });

  it('does not claim there were no disagreements when Claude sent no list', async () => {
    answer({ 'claude.final': { text: 'Jawaban tanpa daftar.' } });
    expect((await run()).results.get('claude.final')!.dissent).toBeUndefined();
  });

  it('reports real activity of the backend', async () => {
    const { of } = await run();
    expect(of('step.activity')).toEqual(
      expect.arrayContaining([
        { type: 'step.activity', step: 'claude.analysis', phase: 'thinking', detail: 'Memetakan penyebab cacat' },
        { type: 'step.activity', step: 'gemini.analysis', phase: 'thinking', detail: 'Memeriksa parameter proses' },
        { type: 'step.activity', step: 'claude.final', phase: 'writing' },
      ]),
    );
  });
});

describe('an agent that fails', () => {
  it.each([
    ['answers with an error', { failure: { status: 500 } }, 'PROVIDER_ERROR'],
    ['does not answer in time', { hang: true }, 'TIMEOUT'],
  ] as const)('Gemini %s: Claude’s work is kept and nobody pretends they collaborated', async (_name, reply, code) => {
    answer({ 'gemini.analysis': reply });
    const { finished, of, results } = await run({}, { deps: depsFor({ STEP_TIMEOUT_SECONDS: '1' }) });
    expect(of('step.failed')).toEqual([expect.objectContaining({ step: 'gemini.analysis', error: expect.objectContaining({ code, retryable: true }) })]);
    expect(results.has('claude.analysis')).toBe(true);
    expect(steps()).not.toContain('claude.final');
    expect(finished).toMatchObject({ outcome: 'partial', collaboration: 'single', missing: ['gemini'] });
  });

  it('keeps Gemini’s work when Claude fails', async () => {
    answer({ 'claude.analysis': { failure: { status: 529, type: 'overloaded_error' } } });
    const { finished, results } = await run();
    expect(results.has('gemini.analysis')).toBe(true);
    expect(finished).toMatchObject({ outcome: 'partial', collaboration: 'single', missing: ['claude'] });
  });

  it('reports a complete failure when both fail', async () => {
    answer({ 'claude.analysis': { failure: { status: 500 } }, 'gemini.analysis': { failure: { status: 503 } } });
    expect((await run()).finished).toMatchObject({ outcome: 'failed', collaboration: 'none', missing: ['claude', 'gemini'] });
  });

  it('fails honestly when its key is missing, without calling anything in its place', async () => {
    const { finished, of } = await run({}, { deps: depsFor({ GEMINI_API_KEY: '' }) });
    expect(of('step.failed')[0]).toMatchObject({ step: 'gemini.analysis', error: { code: 'NOT_CONFIGURED' } });
    expect(emulator.calls.every((call) => call.agent === 'claude')).toBe(true);
    expect(finished.collaboration).toBe('single');
  });

  it('waits for the other agent when a bug of our own breaks one step', async () => {
    const deps = depsFor();
    const record = deps.ledger.record.bind(deps.ledger);
    vi.spyOn(deps.ledger, 'record').mockImplementation(async (entry, reservation) => {
      if (entry.step === 'gemini.analysis') throw new Error('bug di server');
      return record(entry, reservation);
    });
    answer({ 'claude.analysis': { ...ROOM_REPLIES['claude.analysis'], delayMs: 150 } });
    const { events, of, results, finished } = await run({}, { deps });
    expect(of('step.failed')).toEqual([expect.objectContaining({ step: 'gemini.analysis', error: expect.objectContaining({ code: 'INTERNAL' }) })]);
    expect(JSON.stringify(events)).not.toContain('bug di server');
    expect(results.has('claude.analysis')).toBe(true);
    expect(events.at(-1)).toBe(finished);
    expect(finished).toMatchObject({ outcome: 'partial', missing: ['gemini'] });
  });

  it('keeps both analyses when only the synthesis fails', async () => {
    answer({ 'claude.final': { failure: { status: 500 } } });
    expect((await run()).finished).toMatchObject({ outcome: 'partial', collaboration: 'both', missing: [] });
  });
});

describe('retry', () => {
  const failOnce = async () => {
    answer({ 'gemini.analysis': { failure: { status: 503 } } });
    const first = await run();
    emulator.calls.splice(0);
    answer();
    return [...first.results.values()];
  };

  it('repeats only the agent that failed, then finishes the job', async () => {
    const prior = await failOnce();
    const { finished } = await run({ runId: 'run-2', prior });
    expect(steps()).toEqual(['gemini.analysis', 'claude.final']);
    expect(promptOf('claude.final')).toContain('viskositas cat terlalu tinggi');
    expect(finished).toMatchObject({ outcome: 'completed', collaboration: 'both' });
  });

  it('does not reuse demo text in a real answer', async () => {
    const prior = (await failOnce()).map((result): StepResult => ({ ...result, demo: true }));
    await run({ runId: 'run-2', prior });
    expect(steps()).toContain('claude.analysis');
  });
});

describe('DEEP REVIEW', () => {
  it('needs an explicit yes to the cost first', async () => {
    const deps = depsFor();
    const prepared = await prepareRun(requestFor(deps.config, { mode: 'deep' }), deps);
    expect(prepared).toMatchObject({ ok: false, error: { code: 'DEEP_CONFIRMATION_REQUIRED' }, confirmation: { demo: false, average: null } });
    expect(emulator.calls).toHaveLength(0);
    // Asking must not keep any budget reserved.
    expect((await deps.ledger.reserve(50)).ok).toBe(true);
  });

  it('is not offered at all when the budget cannot cover it', async () => {
    const deps = depsFor({ DAILY_BUDGET_USD: '0.05' });
    expect(await prepareRun(requestFor(deps.config, { mode: 'deep' }), deps)).toMatchObject({ ok: false, error: { code: 'BUDGET_EXCEEDED' } });
  });

  it('runs proposal, critique, response and final answer with a single review cycle', async () => {
    const { finished, results } = await run({ mode: 'deep', deepConfirmed: true });
    expect(steps().filter((step) => step !== 'claude.analysis' && step !== 'gemini.analysis')).toEqual([
      'brief',
      'gemini.critique',
      'claude.response',
      'claude.final',
    ]);
    expect(steps().filter((step) => step.endsWith('.analysis')).sort()).toEqual(['claude.analysis', 'gemini.analysis']);
    expect(promptOf('gemini.critique')).toContain('viskositas cat terlalu tinggi');
    expect(promptOf('claude.response')).toContain('belum menghitung waktu flash-off');
    expect(promptOf('claude.final')).toContain('flash-off ditambahkan 8 menit');
    expect(results.get('claude.final')!.dissent).toEqual(DISSENT_REPLY);
    expect(finished).toMatchObject({ outcome: 'completed', collaboration: 'both' });
  });

  it('continues at the critique after it failed', async () => {
    answer({ 'gemini.critique': { failure: { status: 503 } } });
    const first = await run({ mode: 'deep', deepConfirmed: true });
    expect(first.finished).toMatchObject({ outcome: 'partial', collaboration: 'both' });
    emulator.calls.splice(0);
    answer();
    const second = await run({ mode: 'deep', deepConfirmed: true, prior: [...first.results.values()] });
    expect(steps()).toEqual(['gemini.critique', 'claude.response', 'claude.final']);
    expect(second.finished.outcome).toBe('completed');
  });
});

describe('one agent', () => {
  it('QUICK makes a single call to a cheap model', async () => {
    const { finished } = await run({ mode: 'quick', command: 'perbaiki kalimat ini' });
    expect(emulator.calls.map((call) => call.model)).toEqual(['claude-haiku-5-5']);
    expect(emulator.calls[0]!.body.output_config.effort).toBe('low');
    expect(finished).toMatchObject({ outcome: 'completed', collaboration: 'single', missing: [] });
  });

  it('QUICK sends questions about current facts to Gemini with search', async () => {
    const { of } = await run({ mode: 'quick', command: 'harga nikel hari ini' });
    expect(emulator.calls.map((call) => call.model)).toEqual(['gemini-3.5-flash-lite']);
    expect(emulator.calls[0]!.body.tools).toEqual([{ type: 'google_search' }]);
    expect(of('run.started')[0]!.routingReason).toContain('Gemini');
  });

  it('a mention overrides the mode of the UI', async () => {
    await run({ mode: 'team', command: '@gemini cek angka ini' });
    expect(emulator.calls.map((call) => call.model)).toEqual(['gemini-helium']);
    expect(emulator.calls[0]!.prompt).toContain('cek angka ini');
    expect(emulator.calls[0]!.prompt).not.toContain('@gemini');
  });

  it('is refused at once when that agent has no key', async () => {
    const deps = depsFor({ GEMINI_API_KEY: '' });
    const prepared = await prepareRun(requestFor(deps.config, { mode: 'single', agent: 'gemini' }), deps);
    expect(prepared).toMatchObject({ ok: false, error: { code: 'NOT_CONFIGURED' } });
  });
});

describe('Stop', () => {
  it('ends the run at once and keeps what was finished', async () => {
    answer({ 'claude.final': { text: Array.from({ length: 200 }, () => 'kata '), chunkDelayMs: 15 } });
    const controller = new AbortController();
    const { finished, results, of } = await run(
      {},
      {
        signal: controller.signal,
        onEvent: (event) => {
          if (event.type === 'step.delta' && event.step === 'claude.final') controller.abort();
        },
      },
    );
    expect(finished.outcome).toBe('stopped');
    expect(results.has('claude.analysis')).toBe(true);
    expect(of('step.failed')).toEqual([expect.objectContaining({ step: 'claude.final', error: expect.objectContaining({ code: 'STOPPED' }) })]);
  });
});

describe('task understanding', () => {
  it('falls back to a simple brief when the coordinator fails', async () => {
    answer({ brief: { failure: { status: 500 } } });
    const { finished, results } = await run();
    expect(results.get('brief')!.brief).toMatchObject({ origin: 'heuristic' });
    expect(results.get('brief')!.notices).not.toEqual([]);
    expect(finished.outcome).toBe('completed');
  });

  it('asks Gemini’s cheap model when Claude cannot write the brief', async () => {
    emulator.respond('claude', room({ brief: { failure: { status: 529, type: 'overloaded_error' } } }));
    const { results } = await run();
    expect(emulator.calls.filter((call) => stepOf(call) === 'brief').map((call) => call.model)).toEqual(['claude-haiku-5-5', 'gemini-3.5-flash-lite']);
    expect(results.get('brief')!.brief?.origin).toBe('model');
  });
});

describe('long conversations', () => {
  const turns: ContextTurn[] = Array.from({ length: 9 }, (_, index) => ({
    id: `t${index + 1}`,
    command: `Perintah lama nomor ${index + 1}`,
    answer: `Jawaban lama ${index + 1}`,
    at: '2026-12-26T01:00:00Z',
  }));

  it('are summarised once, and both agents get the summary instead of the old turns', async () => {
    const { of } = await run({ context: { turns, preferences: '', notes: [] } });
    expect(steps()[0]).toBe('context');
    expect(of('context.updated')).toEqual([
      { type: 'context.updated', summary: { text: 'RINGKASAN: Diaz memperbaiki lini painting di Bekasi.', coveredTurnIds: ['t1', 't2', 't3', 't4', 't5'], updatedAt: expect.any(String) } },
    ]);
    for (const step of ['claude.analysis', 'gemini.analysis']) {
      expect(promptOf(step)).toContain('RINGKASAN: Diaz memperbaiki');
      expect(promptOf(step)).toContain('Perintah lama nomor 9');
      expect(promptOf(step)).not.toContain('Perintah lama nomor 2');
    }
  });

  it('lose nothing when the summary cannot be written', async () => {
    answer({ context: { failure: { status: 500 } } });
    const { of, finished } = await run({ context: { turns, preferences: '', notes: [] } });
    expect(of('context.updated')).toEqual([]);
    expect(promptOf('claude.analysis')).toContain('Perintah lama nomor 2');
    expect(finished.outcome).toBe('completed');
  });
});

describe('settings', () => {
  it('pass the chosen model, depth and token limit to each provider', async () => {
    const deps = depsFor();
    const settings = requestFor(deps.config).settings;
    await run(
      { settings: { ...settings, effort: 'high', models: { ...settings.models, claudeMain: 'claude-sonnet-5-6' }, maxOutputTokens: { claude: 9_000, gemini: 40_000 } } },
      { deps },
    );
    const claude = emulator.calls.find((call) => stepOf(call) === 'claude.analysis')!;
    const gemini = emulator.calls.find((call) => stepOf(call) === 'gemini.analysis')!;
    expect(claude.body).toMatchObject({ model: 'claude-sonnet-5-6', max_tokens: 9_000, output_config: { effort: 'high' } });
    expect(gemini.body.generation_config).toMatchObject({ max_output_tokens: 40_000, thinking_level: 'high' });
  });

  it.each([
    ['on', true],
    ['off', false],
    ['auto', false],
  ] as const)('search "%s" for a command that needs none: %s', async (search, expected) => {
    const deps = depsFor();
    await run({ settings: { ...requestFor(deps.config).settings, search } }, { deps });
    expect(Boolean(emulator.calls.find((call) => stepOf(call) === 'gemini.analysis')!.body.tools)).toBe(expected);
  });

  it('refuses a model nobody configured', async () => {
    const deps = depsFor();
    const settings = requestFor(deps.config).settings;
    const prepared = await prepareRun(requestFor(deps.config, { settings: { ...settings, models: { ...settings.models, claudeMain: 'gpt-5' } } }), deps);
    expect(prepared).toMatchObject({ ok: false, error: { code: 'MODEL_NOT_FOUND' } });
  });
});

describe('budget', () => {
  it('stops a command that might exceed the limit before anything is sent', async () => {
    const deps = depsFor({ DAILY_BUDGET_USD: '0.05' });
    const prepared = await prepareRun(requestFor(deps.config), deps);
    expect(prepared).toMatchObject({ ok: false, error: { code: 'BUDGET_EXCEEDED' } });
    if (!prepared.ok) expect(prepared.error.message).toMatch(/\$0[.,]05/);
    expect(emulator.calls).toHaveLength(0);
  });

  it('refuses models without a price unless the owner allows them', async () => {
    const strict = depsFor({ GEMINI_MODEL: 'gemini-9-future' });
    expect(await prepareRun(requestFor(strict.config), strict)).toMatchObject({ ok: false, error: { code: 'UNPRICED_MODEL' } });
    const relaxed = depsFor({ GEMINI_MODEL: 'gemini-9-future', ALLOW_UNPRICED_MODELS: 'true' });
    const { results } = await run({}, { deps: relaxed });
    expect(results.get('gemini.analysis')!.usage.priced).toBe(false);
  });

  it('records the real cost of every call and frees the reservation afterwards', async () => {
    const { finished, deps, of } = await run();
    const report = await deps.ledger.report();
    expect(report.recent.map((entry) => entry.step).sort()).toEqual(['brief', 'claude.analysis', 'claude.final', 'gemini.analysis']);
    expect(report.snapshot.dayUsd).toBeCloseTo(finished.costUsd, 10);
    // claude.analysis: 1,000 input at $4 and 500 output at $20 per million.
    expect(report.recent.find((entry) => entry.step === 'claude.analysis')!.costUsd).toBeCloseTo(0.014, 10);
    // gemini.analysis: 1,000 input at $1.50 and 400 + 300 output at $7.50 per million.
    expect(report.recent.find((entry) => entry.step === 'gemini.analysis')!.costUsd).toBeCloseTo(0.00675, 10);
    expect(of('usage').at(-1)!.snapshot.dayUsd).toBeCloseTo(finished.costUsd, 10);
    expect((await deps.ledger.reserve(49.9)).ok).toBe(true);
  });

  it('counts an interrupted call as well', async () => {
    answer({ 'gemini.analysis': { text: 'Setengah jawaban', streamFailure: 'disconnect' } });
    const { of, deps } = await run();
    expect(of('step.failed')[0]!.usage).toMatchObject({ estimated: true });
    expect((await deps.ledger.report()).byAgent.gemini.costUsd).toBeGreaterThan(0);
  });
});

describe('hosts with a time limit per request', () => {
  it('hand over between two steps, so the browser can continue in a new request', async () => {
    answer({ 'claude.analysis': { ...ROOM_REPLIES['claude.analysis'], delayMs: 400 } });
    const first = await run({}, { deps: depsFor({ MAX_RUN_SECONDS: '0.5' }) });
    expect(first.of('run.yielded')).toHaveLength(1);
    expect(first.of('run.finished')).toEqual([]);
    expect(steps()).not.toContain('claude.final');
    const second = await run({ prior: [...first.results.values()] });
    expect(second.finished.outcome).toBe('completed');
  });

  it('do not start a step that would get less than half of the time', async () => {
    answer({ 'claude.analysis': { ...ROOM_REPLIES['claude.analysis'], delayMs: 600 } });
    const { of } = await run({}, { deps: depsFor({ MAX_RUN_SECONDS: '1.1' }) });
    expect(of('run.yielded')).toHaveLength(1);
    expect(steps()).not.toContain('claude.final');
  });

  it('keep going while a step can still have its full time', async () => {
    const { finished } = await run({}, { deps: depsFor({ MAX_RUN_SECONDS: '60', STEP_TIMEOUT_SECONDS: '10' }) });
    expect(finished.outcome).toBe('completed');
  });
});

describe('DEMO', () => {
  it('needs no keys, calls nobody, costs nothing and labels every text', async () => {
    const config = readServerConfig({ USAGE_STORE: 'memory' });
    const ledger = new UsageLedger(new MemoryUsageStore(), config);
    const deps = { config, agents: createAgents(config, { demoPaceMs: 0 }), ledger };
    expect(await prepareRun(requestFor(config, { mode: 'deep' }), deps)).toMatchObject({ ok: false, confirmation: { demo: true } });
    const { results, finished, of } = await run({ mode: 'deep', deepConfirmed: true }, { deps });
    expect(emulator.calls).toHaveLength(0);
    expect(of('run.started')[0]).toMatchObject({ demo: true });
    expect(finished).toMatchObject({ outcome: 'completed', costUsd: 0 });
    for (const [step, result] of results) {
      expect(result.demo, step).toBe(true);
      if (step !== 'brief') expect(result.text, step).toContain('[DEMO]');
    }
    expect((await ledger.report()).recent).toEqual([]);
  });
});

/**
 * In a production build the page and the API routes each get their own copy of every module, while they
 * share one runtime. The agents then throw errors of a class the orchestrator has never seen.
 */
describe('with agents from another copy of the modules', () => {
  async function foreignDeps() {
    vi.resetModules();
    const { createAgents: createForeignAgents } = await import('@/lib/agents');
    const deps = depsFor();
    return { ...deps, agents: createForeignAgents(deps.config, { maxRetries: 0 }) };
  }

  it('still knows why a provider said no', async () => {
    answer({ 'gemini.analysis': { failure: { status: 403, type: 'permission_denied' } } });
    const { of } = await run({}, { deps: await foreignDeps() });
    expect(of('step.failed')[0]).toMatchObject({ step: 'gemini.analysis', error: { code: 'AUTH_FAILED' } });
  });

  it('still books what a broken answer has cost', async () => {
    answer({ 'gemini.analysis': { text: 'Setengah', streamFailure: 'disconnect' } });
    const deps = await foreignDeps();
    const { of } = await run({}, { deps });
    expect(of('step.failed')[0]!.usage!.costUsd).toBeGreaterThan(0);
  });

  it('still treats Stop as a wish, not as a failure of the brief', async () => {
    const controller = new AbortController();
    answer({ brief: () => (setTimeout(() => controller.abort(), 20), { hang: true }) });
    const { finished } = await run({}, { deps: await foreignDeps(), signal: controller.signal });
    expect(finished.outcome).toBe('stopped');
    expect(steps()).toEqual(['brief']);
  });
});
