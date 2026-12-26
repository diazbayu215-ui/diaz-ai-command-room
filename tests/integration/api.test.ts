import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiErrorBody, ProviderStatus, UsageReport } from '@/types/api';
import type { RunRequest, SequencedEvent } from '@/types/run';
import { CLAUDE_KEY, GEMINI_KEY, startProviderEmulator, type EmulatedReply, type ProviderEmulator, type Responder } from '@tests/emulator/provider-emulator';
import { ROOM_REPLIES, room, stepOf } from '@tests/emulator/room';

// Outside a Next.js server there is no request scope; the promise only has to be kept, not awaited.
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (task: Promise<unknown> | (() => unknown)) => void (typeof task === 'function' ? task() : task),
}));

const ORIGIN = 'http://room.test';
const PASSCODE = 'kata-sandi-diaz';
const SECRET = 's'.repeat(40);

let emulator: ProviderEmulator;
beforeAll(async () => {
  emulator = await startProviderEmulator();
});
afterAll(() => emulator.close());

function answer(overrides: Record<string, EmulatedReply | Responder> = {}): void {
  emulator.respond('claude', room(overrides));
  emulator.respond('gemini', room(overrides));
}

let logged: string[];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...parts) => void logged.push(parts.join(' ')));
  emulator.calls.splice(0);
  emulator.lookups.splice(0);
  answer();
  configure();
});

/** Starts a fresh server with these settings. */
function configure(env: Record<string, string> = {}): void {
  delete (globalThis as Record<symbol, unknown>)[Symbol.for('diaz.runtime')];
  vi.unstubAllEnvs();
  const settings = {
    ANTHROPIC_API_KEY: CLAUDE_KEY,
    GEMINI_API_KEY: GEMINI_KEY,
    CLAUDE_API_BASE_URL: emulator.url,
    GEMINI_API_BASE_URL: emulator.url,
    APP_PASSCODE: PASSCODE,
    SESSION_SECRET: SECRET,
    USAGE_STORE: 'memory',
    DAILY_BUDGET_USD: '50',
    MONTHLY_BUDGET_USD: '500',
    ...env,
  };
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
}

const routes = {
  runs: () => import('@/app/api/runs/route'),
  login: () => import('@/app/api/auth/login/route'),
  status: () => import('@/app/api/status/route'),
  usage: () => import('@/app/api/usage/route'),
};

function call(path: string, init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}): Request {
  const { method = 'GET', body, cookie, headers } = init;
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: 'room.test',
      origin: ORIGIN,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

async function signIn(): Promise<string> {
  const { POST } = await routes.login();
  const response = await POST(call('/api/auth/login', { method: 'POST', body: { passcode: PASSCODE } }));
  expect(response.status).toBe(200);
  return response.headers.get('set-cookie')!.split(';')[0]!;
}

const command = (values: Partial<RunRequest> = {}): RunRequest => ({
  runId: 'run-1',
  threadId: 'thread-1',
  turnId: 'turn-1',
  command: 'Analisis cara mengurangi orange peel.',
  mode: 'team',
  agent: 'auto',
  context: { turns: [], preferences: '', notes: [] },
  attachments: [],
  settings: {
    models: { claudeMain: 'claude-opus-5-6', claudeFast: 'claude-haiku-5-5', geminiMain: 'gemini-helium', geminiFast: 'gemini-3.5-flash-lite' },
    effort: 'auto',
    search: 'auto',
    maxOutputTokens: { claude: 16_000, gemini: 32_768 },
    instructions: { claude: '', gemini: '' },
  },
  prior: [],
  deepConfirmed: false,
  limits: {},
  clientUsage: { day: '', dayUsd: 0, month: '', monthUsd: 0 },
  ...values,
});

async function send(cookie: string, values: Partial<RunRequest> = {}): Promise<Response> {
  const { POST } = await routes.runs();
  return POST(call('/api/runs', { method: 'POST', body: command(values), cookie }));
}

async function readEvents(response: Response): Promise<SequencedEvent[]> {
  const text = await response.text();
  return [...text.matchAll(/^data: (.+)$/gm)].map((match) => JSON.parse(match[1]!) as SequencedEvent);
}

const errorOf = async (response: Response) => ((await response.json()) as ApiErrorBody).error;

describe('access', () => {
  it.each(['runs', 'status', 'usage'] as const)('/api/%s needs a session', async (name) => {
    const { GET } = await routes[name]();
    const response = await GET(call(`/api/${name}?id=run-1`));
    expect(response.status).toBe(401);
    expect(await errorOf(response)).toMatchObject({ code: 'AUTH_REQUIRED' });
  });

  it('refuses a command without a session, with a forged one, and from another website', async () => {
    const { POST } = await routes.runs();
    expect((await POST(call('/api/runs', { method: 'POST', body: command() }))).status).toBe(401);
    const forged = `diaz_session=${Date.now() + 1e9}.abc.def`;
    expect((await POST(call('/api/runs', { method: 'POST', body: command(), cookie: forged }))).status).toBe(401);
    const cookie = await signIn();
    const foreign = await POST(call('/api/runs', { method: 'POST', body: command(), cookie, headers: { origin: 'https://evil.example' } }));
    expect(foreign.status).toBe(403);
    expect(emulator.calls).toHaveLength(0);
  });

  it('refuses to work with real keys but no passcode', async () => {
    configure({ APP_PASSCODE: '' });
    const { POST } = await routes.runs();
    const response = await POST(call('/api/runs', { method: 'POST', body: command() }));
    expect(response.status).toBe(503);
    expect(await errorOf(response)).toMatchObject({ code: 'AUTH_NOT_CONFIGURED' });
    expect(emulator.calls).toHaveLength(0);
  });

  it('names a broken setting without showing its value', async () => {
    configure({ DAILY_BUDGET_USD: 'lima-dolar' });
    const { GET } = await routes.status();
    const response = await GET(call('/api/status'));
    expect(response.status).toBe(500);
    const error = await errorOf(response);
    expect(error).toMatchObject({ code: 'CONFIG_INVALID' });
    expect(error.message).toContain('DAILY_BUDGET_USD');
    expect(error.message).not.toContain('lima-dolar');
  });
});

describe('login', () => {
  it('sets a cookie that scripts cannot read', async () => {
    const { POST } = await routes.login();
    const response = await POST(
      call('/api/auth/login', { method: 'POST', body: { passcode: PASSCODE }, headers: { 'x-forwarded-proto': 'https' } }),
    );
    const cookie = response.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^diaz_session=/);
    for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(cookie).toContain(attribute);
    expect(cookie).not.toContain(PASSCODE);
  });

  it('takes the passcode with the spaces that come along when it is pasted', async () => {
    const { POST } = await routes.login();
    expect((await POST(call('/api/auth/login', { method: 'POST', body: { passcode: ` ${PASSCODE}\n` } }))).status).toBe(200);
  });

  it('slows down guessing', async () => {
    const { POST } = await routes.login();
    const guess = () => POST(call('/api/auth/login', { method: 'POST', body: { passcode: 'salah-tebak' } }));
    for (let attempt = 0; attempt < 5; attempt += 1) expect((await guess()).status).toBe(401);
    const blocked = await guess();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    // Even the right passcode has to wait now.
    expect((await POST(call('/api/auth/login', { method: 'POST', body: { passcode: PASSCODE } }))).status).toBe(429);
  });

  it('signs out', async () => {
    const { DELETE } = await routes.login();
    const response = await DELETE(call('/api/auth/login', { method: 'DELETE', cookie: await signIn() }));
    expect(response.headers.get('set-cookie')).toMatch(/^diaz_session=;.*Max-Age=0/);
  });
});

describe('a command', () => {
  it('is streamed event by event until the final answer', async () => {
    const response = await send(await signIn());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('cache-control')).toContain('no-transform');
    const events = await readEvents(response);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
    expect(events[0]).toMatchObject({ type: 'run.started', mode: 'team' });
    expect(events.at(-1)).toMatchObject({ type: 'run.finished', outcome: 'completed', collaboration: 'both' });
  });

  it('can be picked up again after a lost connection, without calling the agents twice', async () => {
    const cookie = await signIn();
    const all = await readEvents(await send(cookie));
    const { GET } = await routes.runs();
    const rest = await readEvents(await GET(call('/api/runs?id=run-1&after=5', { cookie })));
    expect(rest).toEqual(all.slice(5));
    // The same command sent again, for example by a nervous network stack, joins the existing run.
    expect(await readEvents(await send(cookie))).toEqual(all);
    expect(emulator.calls).toHaveLength(4);
  });

  it('stops when Diaz asks for it', async () => {
    answer({ 'claude.final': { text: Array.from({ length: 300 }, () => 'kata '), chunkDelayMs: 15 } });
    const cookie = await signIn();
    const response = await send(cookie);
    const { DELETE } = await routes.runs();
    await vi.waitFor(() => expect(emulator.calls.some((item) => stepOf(item) === 'claude.final')).toBe(true));
    const stopped = await DELETE(call('/api/runs?id=run-1', { method: 'DELETE', cookie }));
    expect(stopped.status).toBe(202);
    expect((await readEvents(response)).at(-1)).toMatchObject({ type: 'run.finished', outcome: 'stopped' });
  });

  it('says so when there is nothing to stop or to continue', async () => {
    const cookie = await signIn();
    const { GET, DELETE } = await routes.runs();
    expect((await GET(call('/api/runs?id=hilang', { cookie }))).status).toBe(404);
    const response = await DELETE(call('/api/runs?id=hilang', { method: 'DELETE', cookie }));
    expect(response.status).toBe(404);
    expect(await errorOf(response)).toMatchObject({ code: 'RUN_NOT_FOUND' });
  });

  it('is refused when the input is broken, too large or not JSON', async () => {
    const cookie = await signIn();
    const { POST } = await routes.runs();
    const post = (body: unknown, headers?: Record<string, string>) => POST(call('/api/runs', { method: 'POST', body, cookie, headers }));
    expect((await post(command({ command: '' }))).status).toBe(400);
    expect((await post('{oops')).status).toBe(400);
    expect((await post(command(), { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await post(command({ command: 'x'.repeat(4_500_000) }))).status).toBe(413);
    expect(emulator.calls).toHaveLength(0);
  });

  it('is limited in number, per minute and at the same time', async () => {
    configure({ MAX_CONCURRENT_RUNS: '1', RATE_LIMIT_RUNS_PER_MINUTE: '2' });
    answer({ brief: { ...ROOM_REPLIES.brief, delayMs: 300 } });
    const cookie = await signIn();
    const first = await send(cookie, { runId: 'run-1' });
    const second = await send(cookie, { runId: 'run-2' });
    expect(second.status).toBe(429);
    expect(await errorOf(second)).toMatchObject({ code: 'TOO_MANY_RUNS' });
    await readEvents(first);
    // The refused command did not use up the allowance of this minute.
    await readEvents(await send(cookie, { runId: 'run-3' }));
    const fourth = await send(cookie, { runId: 'run-4' });
    expect(fourth.status).toBe(429);
    expect(await errorOf(fourth)).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
  });

  it('in DEEP mode first shows what it may cost', async () => {
    const cookie = await signIn();
    const response = await send(cookie, { mode: 'deep' });
    expect(response.status).toBe(409);
    const body = (await response.json()) as ApiErrorBody;
    expect(body.error.code).toBe('DEEP_CONFIRMATION_REQUIRED');
    expect(body.confirmation!.estimate.maxUsd).toBeGreaterThan(0);
    expect(body.confirmation!.estimate.steps.map((step) => step.step)).toContain('gemini.critique');
    expect(body.confirmation!.average).toBeNull();
    expect(emulator.calls).toHaveLength(0);

    await readEvents(await send(cookie, { mode: 'deep', deepConfirmed: true }));
    const next = (await (await send(cookie, { mode: 'deep', runId: 'run-2', turnId: 'turn-2' })).json()) as ApiErrorBody;
    expect(next.confirmation!.average).toMatchObject({ runs: 1 });
    expect(next.confirmation!.average!.costUsd).toBeGreaterThan(0);
  });

  it('never reveals keys, not to the browser and not in the log', async () => {
    answer({ 'gemini.analysis': { failure: { status: 403, type: 'permission_denied', message: `Key ${GEMINI_KEY} is not allowed` } } });
    const cookie = await signIn();
    const text = await (await send(cookie)).text();
    expect(text).toContain('AUTH_FAILED');
    for (const output of [text, logged.join('\n')]) {
      for (const secret of [CLAUDE_KEY, GEMINI_KEY, PASSCODE, SECRET]) expect(output).not.toContain(secret);
    }
    expect(logged.join('\n')).toContain('AUTH_FAILED');
  });
});

describe('status', () => {
  const states = async (cookie: string, query = '') => {
    const { GET } = await routes.status();
    const response = await GET(call(`/api/status${query}`, { cookie }));
    expect(response.status).toBe(200);
    return ((await response.json()) as { providers: ProviderStatus[] }).providers;
  };

  it('asks both providers without spending tokens, and remembers the answer for a while', async () => {
    const cookie = await signIn();
    expect(await states(cookie)).toEqual([
      expect.objectContaining({ agent: 'claude', state: 'connected', model: 'claude-opus-5-6' }),
      expect.objectContaining({ agent: 'gemini', state: 'connected', model: 'gemini-helium' }),
    ]);
    await states(cookie);
    expect(emulator.lookups.sort()).toEqual(['claude-opus-5-6', 'gemini-helium']);
    expect(emulator.calls).toHaveLength(0);
  });

  it('reports a rejected key and a missing one', async () => {
    configure({ ANTHROPIC_API_KEY: 'sk-ant-wrong-key-000', GEMINI_API_KEY: '' });
    const [claude, gemini] = await states(await signIn());
    expect(claude).toMatchObject({ state: 'error', error: { code: 'AUTH_FAILED' } });
    expect(gemini).toMatchObject({ state: 'not_configured' });
  });

  it('is honest about DEMO', async () => {
    configure({ ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '', APP_PASSCODE: '', SESSION_SECRET: '' });
    expect((await states('')).map((item) => item.state)).toEqual(['demo', 'demo']);
    expect(emulator.calls).toHaveLength(0);
  });
});

describe('usage', () => {
  it('reports what was really spent', async () => {
    const cookie = await signIn();
    const events = await readEvents(await send(cookie));
    const finished = events.at(-1)!;
    const { GET } = await routes.usage();
    const report = (await (await GET(call('/api/usage?dailyUsd=2', { cookie }))).json()) as UsageReport;
    expect(report.snapshot.dayUsd).toBeCloseTo(finished.type === 'run.finished' ? finished.costUsd : NaN, 10);
    expect(report.snapshot.dayLimitUsd).toBe(2);
    expect(report.byAgent.gemini.calls).toBe(1);
  });
});
