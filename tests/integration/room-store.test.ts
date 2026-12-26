import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readServerConfig } from '@/config/env';
import { roomApi } from '@/lib/client/api';
import { RoomStore } from '@/lib/client/room-store';
import { publicConfig } from '@/lib/server/public-config';
import { RoomDatabase } from '@/lib/storage/database';
import type { DraftFile, Turn } from '@/types/chat';
import { CLAUDE_KEY, GEMINI_KEY, startProviderEmulator, type EmulatedReply, type ProviderEmulator, type Responder } from '@tests/emulator/provider-emulator';
import { DISSENT_REPLY, ROOM_REPLIES, room, stepOf } from '@tests/emulator/room';

vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (task: Promise<unknown> | (() => unknown)) => void (typeof task === 'function' ? task() : task),
}));

const ORIGIN = 'http://room.test';
const PASSCODE = 'kata-sandi-diaz';
const RUNTIME = Symbol.for('diaz.runtime');

let emulator: ProviderEmulator;
beforeAll(async () => {
  emulator = await startProviderEmulator();
});
afterAll(() => emulator.close());

const answer = (overrides: Record<string, EmulatedReply | Responder> = {}) => {
  emulator.respond('claude', room(overrides));
  emulator.respond('gemini', room(overrides));
};

/** The line between the browser and the server, which the tests can damage. */
const network = {
  online: true,
  cookie: '',
  requests: [] as string[],
  /** Breaks the next event stream after this many bytes. */
  cutNextStreamAfter: null as number | null,
};

const routes: Record<string, () => Promise<Record<string, unknown>>> = {
  '/api/runs': () => import('@/app/api/runs/route'),
  '/api/auth/login': () => import('@/app/api/auth/login/route'),
  '/api/status': () => import('@/app/api/status/route'),
  '/api/usage': () => import('@/app/api/usage/route'),
};

function cut(response: Response, bytes: number): Response {
  const reader = response.body!.getReader();
  let left = bytes;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) return controller.close();
      if (value.byteLength >= left) {
        controller.enqueue(value.slice(0, left));
        void reader.cancel();
        // Give the reader a chance to take the last piece before the line goes dead.
        setTimeout(() => controller.error(new TypeError('network error')), 5);
        return;
      }
      left -= value.byteLength;
      controller.enqueue(value);
    },
  });
  return new Response(body, { status: response.status, headers: response.headers });
}

function plugIn(): void {
  const outside = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
    if (typeof input !== 'string' || !input.startsWith('/')) return outside(input, init);
    if (!network.online) throw new TypeError('Failed to fetch');
    const method = init.method ?? 'GET';
    network.requests.push(`${method} ${input}`);
    const handler = (await routes[input.split('?')[0]!]!())[method] as (request: Request) => Promise<Response>;
    const headers = { ...(init.headers as Record<string, string>), host: 'room.test', origin: ORIGIN, cookie: network.cookie };
    const response = await handler(new Request(`${ORIGIN}${input}`, { ...init, headers }));
    const cookie = response.headers.get('set-cookie');
    if (cookie) network.cookie = cookie.split(';')[0]!;
    if (network.cutNextStreamAfter !== null && response.headers.get('content-type')?.includes('event-stream')) {
      const bytes = network.cutNextStreamAfter;
      network.cutNextStreamAfter = null;
      return cut(response, bytes);
    }
    return response;
  });
}

const restartServer = () => delete (globalThis as Record<symbol, unknown>)[RUNTIME];

function configure(env: Record<string, string> = {}): void {
  restartServer();
  const settings = {
    ANTHROPIC_API_KEY: CLAUDE_KEY,
    GEMINI_API_KEY: GEMINI_KEY,
    CLAUDE_API_BASE_URL: emulator.url,
    GEMINI_API_BASE_URL: emulator.url,
    APP_PASSCODE: PASSCODE,
    SESSION_SECRET: 's'.repeat(40),
    USAGE_STORE: 'memory',
    DAILY_BUDGET_USD: '50',
    MONTHLY_BUDGET_USD: '500',
    ...env,
  };
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
}

let databaseName: string;
let count = 0;
const opened: RoomStore[] = [];

async function openApp(options: { openStorage?: () => Promise<RoomDatabase> } = {}): Promise<RoomStore> {
  const store = new RoomStore({
    config: publicConfig(readServerConfig()),
    api: roomApi,
    openStorage: options.openStorage ?? (() => RoomDatabase.open(databaseName)),
    pause: () => new Promise((resolve) => setTimeout(resolve, 5)),
  });
  opened.push(store);
  await store.start();
  return store;
}

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  for (const store of opened.splice(0)) store.close();
  databaseName = `room-${(count += 1)}`;
  emulator.calls.splice(0);
  Object.assign(network, { online: true, cookie: '', requests: [], cutNextStreamAfter: null });
  answer();
  configure();
  plugIn();
  await roomApi.signIn(PASSCODE);
});

const lastTurn = (store: RoomStore): Turn => store.getState().turns.at(-1)!;
const settled = (store: RoomStore) => vi.waitFor(() => expect(store.getState().connections).toEqual({}), { timeout: 8_000 });
const steps = () => emulator.calls.map(stepOf);
const texts = (turn: Turn) => Object.fromEntries(Object.values(turn.run.steps).map((view) => [view.step, view.result?.text ?? view.text]));

async function sendAndWait(store: RoomStore, command: string, files: DraftFile[] = []): Promise<Turn> {
  await store.send(command, files);
  await settled(store);
  return lastTurn(store);
}

describe('one command', () => {
  it('ends as separate messages of both agents plus one final answer', async () => {
    const store = await openApp();
    const turn = await sendAndWait(store, 'Kurangi defect orange peel di lini painting');
    expect(turn.run).toMatchObject({ status: 'completed', collaboration: 'both', demo: false });
    expect(texts(turn)['claude.analysis']).toContain('viskositas cat');
    expect(texts(turn)['gemini.analysis']).toContain('Suhu booth');
    expect(turn.run.steps['claude.final']!.result).toMatchObject({ dissent: DISSENT_REPLY });
    expect(store.getState().threads).toMatchObject([{ title: 'Kurangi defect orange peel di lini painting' }]);
    expect(store.getState().usage!.dayUsd).toBeCloseTo(turn.run.costUsd, 10);
  });

  it('is still there after the app was closed and opened again', async () => {
    const turn = await sendAndWait(await openApp(), 'Halo tim');
    const again = await openApp();
    expect(again.getState().turns).toEqual([turn]);
    expect(network.requests.filter((request) => request.startsWith('POST /api/runs'))).toHaveLength(1);
  });

  it('follows the mention instead of the selected mode', async () => {
    const turn = await sendAndWait(await openApp(), '@gemini cek angka ini');
    expect(turn.run).toMatchObject({ mode: 'single', agent: 'gemini', collaboration: 'single' });
    expect(opened.at(-1)!.getState().threads[0]!.title).toBe('cek angka ini');
    expect(emulator.calls.every((call) => call.agent === 'gemini')).toBe(true);
  });

  const csv = (): DraftFile => {
    const blob = new Blob(['suhu,24\nviskositas,18'], { type: 'text/csv' });
    return { id: 'f1', kind: 'text', name: 'proses.csv', mime: 'text/csv', size: blob.size, blob };
  };
  const readers = () => emulator.calls.filter((call) => call.prompt.includes('viskositas,18')).map(stepOf);

  it('carries files to both agents', async () => {
    const turn = await sendAndWait(await openApp(), 'Baca datanya', [csv()]);
    expect(turn.files).toEqual([{ id: 'f1', kind: 'text', name: 'proses.csv', mime: 'text/csv', size: 21 }]);
    expect(readers()).toEqual(expect.arrayContaining(['claude.analysis', 'gemini.analysis']));
  });

  it('never leaves a file out silently when the phone storage is full', async () => {
    answer({ 'gemini.analysis': { failure: { status: 400, message: 'broken' } } });
    const store = await openApp({
      openStorage: async () => {
        const database = await RoomDatabase.open(databaseName);
        vi.spyOn(database, 'saveFiles').mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
        return database;
      },
    });
    const turn = await sendAndWait(store, 'Baca datanya', [csv()]);
    expect(readers()).toContain('claude.analysis');
    expect(store.getState().storage).toBe('unavailable');

    // Later the file is gone, so a retry has to say so instead of asking Gemini about nothing.
    emulator.calls.splice(0);
    answer();
    await store.continueTurn(turn.id);
    await settled(store);
    expect(emulator.calls).toHaveLength(0);
    expect(lastTurn(store).run.error!.message).toContain('Lampiran');
    expect(lastTurn(store).run.steps['claude.analysis']!.status).toBe('done');
  });
});

describe('conversations', () => {
  it('remember earlier turns, each thread for itself', async () => {
    const store = await openApp();
    await sendAndWait(store, 'Pabrik kami di Bekasi');
    await sendAndWait(store, 'Apa langkah berikutnya?');
    const second = emulator.calls.filter((call) => stepOf(call) === 'gemini.analysis')[1]!;
    expect(second.prompt).toContain('Pabrik kami di Bekasi');
    expect(second.prompt).toContain('Turunkan viskositas dan catat suhu booth');

    await store.openThread(null);
    await sendAndWait(store, 'Topik yang lain sama sekali');
    expect(emulator.calls.filter((call) => stepOf(call) === 'gemini.analysis')[2]!.prompt).not.toContain('Bekasi');
    expect(store.getState().threads.map((thread) => thread.title)).toEqual(['Topik yang lain sama sekali', 'Pabrik kami di Bekasi']);
  });

  it('are summarised once when they get long', async () => {
    const store = await openApp();
    await store.updateSettings({ mode: 'quick' });
    for (let index = 1; index <= 10; index += 1) await sendAndWait(store, `Perintah nomor ${index}`);
    await sendAndWait(store, 'Perintah nomor 11');
    expect(steps().filter((step) => step === 'context')).toHaveLength(1);
    const last = emulator.calls.at(-1)!.prompt;
    expect(last).toContain('RINGKASAN: Diaz memperbaiki lini painting');
    expect(last).not.toContain('Perintah nomor 2\n');
    expect((await openApp()).getState().threads[0]!.summary!.coveredTurnIds.length).toBeGreaterThan(0);
  });

  it('use the notes and preferences Diaz wrote', async () => {
    const store = await openApp();
    await store.updateSettings({ preferences: 'Selalu pakai satuan metrik' });
    await sendAndWait(store, 'Mulai');
    await store.updateThread(store.getState().threadId!, { notes: ['Anggaran maksimal 50 juta'] });
    await sendAndWait(store, 'Lanjut');
    const prompt = emulator.calls.filter((call) => stepOf(call) === 'claude.analysis')[1]!.prompt;
    expect(prompt).toContain('Selalu pakai satuan metrik');
    expect(prompt).toContain('Anggaran maksimal 50 juta');
  });

  it('can be deleted for good, even while an agent is working', async () => {
    answer({ 'claude.analysis': { text: Array.from({ length: 200 }, () => 'kata '), chunkDelayMs: 10 } });
    const store = await openApp();
    await store.send('Akan dihapus');
    await vi.waitFor(() => expect(steps()).toContain('claude.analysis'));
    await store.deleteThread(store.getState().threadId!);
    expect(store.getState()).toMatchObject({ threads: [], turns: [], threadId: null });
    await vi.waitFor(() => expect(emulator.calls.find((call) => stepOf(call) === 'claude.analysis')!.aborted).toBe(true));
    const again = await openApp();
    expect(again.getState()).toMatchObject({ threads: [], turns: [] });
  });
});

describe('when something goes wrong', () => {
  it('only the failed agent is repeated, then Claude merges the results', async () => {
    answer({ 'gemini.analysis': { failure: { status: 400, message: 'broken' } } });
    const store = await openApp();
    const turn = await sendAndWait(store, 'Analisis ini');
    expect(turn.run).toMatchObject({ status: 'partial', collaboration: 'single', missing: ['gemini'] });
    const firstCost = turn.run.costUsd;

    emulator.calls.splice(0);
    answer();
    await store.continueTurn(turn.id);
    await settled(store);
    expect(steps()).toEqual(['gemini.analysis', 'claude.final']);
    expect(lastTurn(store).run).toMatchObject({ status: 'completed', collaboration: 'both' });
    expect(lastTurn(store).run.costUsd).toBeGreaterThan(firstCost);
  });

  it('the connection light of a failed agent is checked again at once', async () => {
    const store = await openApp();
    await store.refreshStatus(false);
    expect(store.getState().providers.gemini).toMatchObject({ state: 'connected' });
    network.requests.splice(0);
    answer({ 'gemini.analysis': { failure: { status: 401, message: 'bad key' } } });
    await sendAndWait(store, 'Analisis ini');
    await vi.waitFor(() => expect(network.requests.filter((request) => /^GET \/api\/status\?.*refresh=1/.test(request))).toHaveLength(1));
  });

  it('a broken connection leaves no gap and no double text', async () => {
    network.cutNextStreamAfter = 1_500;
    const store = await openApp();
    const seen: string[] = [];
    store.subscribe(() => seen.push(...Object.values(store.getState().connections)));
    const turn = await sendAndWait(store, 'Tetap lanjut');
    expect(seen).toContain('reconnecting');
    expect(network.requests.some((request) => request.startsWith('GET /api/runs?id='))).toBe(true);
    expect(turn.run.status).toBe('completed');
    expect(texts(turn)['claude.analysis']).toBe('**Inti:** viskositas cat terlalu tinggi saat penyemprotan.');
    expect(emulator.calls).toHaveLength(4);
  });

  it('the app can be closed while the server keeps working', async () => {
    answer({ 'claude.final': { ...ROOM_REPLIES['claude.final'], delayMs: 200 } });
    const first = await openApp();
    await first.send('Kerjakan sambil saya tutup');
    await vi.waitFor(() => expect(steps()).toContain('claude.final'));
    first.close();
    const second = await openApp();
    expect(lastTurn(second).run.status).toBe('running');
    await settled(second);
    expect(lastTurn(second).run).toMatchObject({ status: 'completed', collaboration: 'both' });
    expect(emulator.calls).toHaveLength(4);
  });

  it('opening twice in a row picks work up only once', async () => {
    answer({ 'claude.final': { ...ROOM_REPLIES['claude.final'], delayMs: 200 } });
    const first = await openApp();
    await first.send('Kerjakan');
    await vi.waitFor(() => expect(steps()).toContain('claude.final'));
    first.close();
    network.requests.splice(0);
    const store = new RoomStore({ config: publicConfig(readServerConfig()), api: roomApi, openStorage: () => RoomDatabase.open(databaseName) });
    opened.push(store);
    // React does this to every component in development.
    const interrupted = store.start();
    store.close();
    await Promise.all([interrupted, store.start()]);
    await settled(store);
    expect(network.requests.filter((request) => request.startsWith('GET /api/runs'))).toHaveLength(1);
    expect(lastTurn(store).run.status).toBe('completed');
  });

  it('work lost in a server restart can be continued from the last finished step', async () => {
    answer({ 'claude.final': { ...ROOM_REPLIES['claude.final'], delayMs: 200 } });
    const first = await openApp();
    await first.send('Server akan mati');
    await vi.waitFor(() => expect(steps()).toContain('claude.final'));
    first.close();
    restartServer();
    const store = await openApp();
    await settled(store);
    expect(lastTurn(store).run).toMatchObject({ status: 'interrupted' });
    emulator.calls.splice(0);
    answer();
    await store.continueTurn(lastTurn(store).id);
    await settled(store);
    expect(steps()).toEqual(['claude.final']);
    expect(lastTurn(store).run.status).toBe('completed');
  });

  it('a refused command stays on screen with the reason', async () => {
    configure({ DAILY_BUDGET_USD: '0.01' });
    const store = await openApp();
    const turn = await sendAndWait(store, 'Terlalu mahal');
    expect(turn).toMatchObject({ command: 'Terlalu mahal', run: { status: 'failed', error: { code: 'BUDGET_EXCEEDED' } } });
    expect(emulator.calls).toHaveLength(0);
  });

  it('says so when the command never reached the server', async () => {
    const store = await openApp();
    network.online = false;
    const sending = store.send('Tanpa sinyal');
    await vi.waitFor(() => expect(Object.values(store.getState().connections)).toEqual(['reconnecting']));
    network.online = true;
    await sending;
    await settled(store);
    expect(lastTurn(store).run).toMatchObject({ status: 'failed', error: { code: 'NETWORK', retryable: true } });
    await store.continueTurn(lastTurn(store).id);
    await settled(store);
    expect(lastTurn(store).run.status).toBe('completed');
  });

  it('an expired session asks for the passcode and loses nothing', async () => {
    const store = await openApp();
    network.cookie = '';
    await sendAndWait(store, 'Sesi habis');
    expect(store.getState().signedOut).toBe(true);
    await store.signIn(PASSCODE);
    expect(store.getState().signedOut).toBe(false);
    await store.continueTurn(lastTurn(store).id);
    await settled(store);
    expect(lastTurn(store).run.status).toBe('completed');
  });

  it('the room works without storage, and says that nothing is kept', async () => {
    const store = await openApp({ openStorage: () => Promise.reject(new Error('blocked')) });
    expect(store.getState().storage).toBe('unavailable');
    await sendAndWait(store, 'Pertama');
    expect((await sendAndWait(store, 'Kedua')).run.status).toBe('completed');
    expect(emulator.calls.at(-1)!.prompt).toContain('Pertama');
  });
});

describe('Stop', () => {
  it('stops the agents on the server and allows to continue later', async () => {
    answer({ 'claude.final': { text: Array.from({ length: 300 }, () => 'kata '), chunkDelayMs: 10 } });
    const store = await openApp();
    await store.send('Panjang sekali');
    await vi.waitFor(() => expect(lastTurn(store).run.steps['claude.final']?.text).toBeTruthy());
    await store.stop(lastTurn(store).id);
    await settled(store);
    expect(lastTurn(store).run).toMatchObject({ status: 'stopped' });
    expect(emulator.calls.at(-1)!.aborted).toBe(true);
    answer();
    emulator.calls.splice(0);
    await store.continueTurn(lastTurn(store).id);
    await settled(store);
    expect(steps()).toEqual(['claude.final']);
  });

  it('also works in the moment before the server has answered', async () => {
    answer({ brief: { ...ROOM_REPLIES.brief, delayMs: 150 } });
    const store = await openApp();
    const leave = store.subscribe(() => {
      if (!Object.values(store.getState().connections).includes('sending')) return;
      leave();
      void store.stop(lastTurn(store).id);
    });
    await sendAndWait(store, 'Batal!');
    expect(lastTurn(store).run.status).toBe('stopped');
    expect(steps()).not.toContain('claude.analysis');
  });
});

describe('DEEP REVIEW', () => {
  const asked = (store: RoomStore) => vi.waitFor(() => expect(store.getState().confirmation).not.toBeNull());

  it('shows the price first, and starts only after a yes', async () => {
    const store = await openApp();
    const declined = store.send('@deep Nilai rencana ini');
    await asked(store);
    expect(store.getState().confirmation).toMatchObject({ demo: false, average: null });
    expect(store.getState().confirmation!.estimate.maxUsd).toBeGreaterThan(0);
    expect(store.getState().turns).toEqual([]);
    store.declineDeep();
    // The composer keeps the text, because nothing was sent.
    expect(await declined).toBe(false);
    expect(store.getState()).toMatchObject({ confirmation: null, turns: [], threads: [] });

    const sent = store.send('@deep Nilai rencana ini');
    await asked(store);
    await store.confirmDeep();
    expect(await sent).toBe(true);
    await settled(store);
    expect(store.getState().confirmation).toBeNull();
    expect(Object.keys(lastTurn(store).run.steps)).toEqual(['brief', 'claude.analysis', 'gemini.analysis', 'gemini.critique', 'claude.response', 'claude.final']);
    expect(emulator.calls).toHaveLength(6);
  });

  it('keeps a command on screen that was refused before its price was known', async () => {
    configure({ DAILY_BUDGET_USD: '0.01' });
    const store = await openApp();
    expect(await store.send('@deep Terlalu mahal')).toBe(true);
    expect(lastTurn(store).run).toMatchObject({ status: 'failed', error: { code: 'BUDGET_EXCEEDED' } });
  });
});

describe('hosts with a time limit', () => {
  it('are continued automatically', async () => {
    configure({ MAX_RUN_SECONDS: '0.6' });
    answer({ 'claude.analysis': { ...ROOM_REPLIES['claude.analysis'], delayMs: 450 } });
    const store = await openApp();
    const turn = await sendAndWait(store, 'Lama');
    expect(network.requests.filter((request) => request.startsWith('POST /api/runs'))).toHaveLength(2);
    expect(turn.run).toMatchObject({ status: 'completed', collaboration: 'both' });
    expect(steps()).toEqual(expect.arrayContaining(['claude.final']));
    expect(emulator.calls).toHaveLength(4);
  });
});

describe('settings', () => {
  it('are remembered and reach the provider', async () => {
    const store = await openApp();
    await store.updateSettings({ mode: 'single', agent: 'claude', models: { claudeMain: 'claude-sonnet-5-6' }, instructions: { claude: 'Jawab dengan poin', gemini: '' } });
    const again = await openApp();
    await sendAndWait(again, 'Halo');
    expect(emulator.calls[0]).toMatchObject({ model: 'claude-sonnet-5-6' });
    expect(emulator.calls[0]!.prompt).toContain('Jawab dengan poin');
  });

  it('ignore a chosen model that the server no longer offers', async () => {
    const store = await openApp();
    await store.updateSettings({ models: { claudeMain: 'claude-sudah-pensiun' } });
    expect((await sendAndWait(store, 'Halo')).run.status).toBe('completed');
  });

  it('keep the spending in mind when the server forgets it', async () => {
    const store = await openApp();
    const spent = (await sendAndWait(store, 'Pertama')).run.costUsd;
    restartServer();
    const again = await openApp();
    await again.refreshUsage();
    expect(again.getState().usage!.dayUsd).toBeCloseTo(spent, 10);
  });

  it('show whether both providers can be reached', async () => {
    const store = await openApp();
    await store.refreshStatus(false);
    expect(store.getState().providers).toMatchObject({ claude: { state: 'connected' }, gemini: { state: 'connected' } });
    network.online = false;
    await store.refreshStatus(true);
    expect(store.getState().providers).toMatchObject({ claude: { state: 'error', error: { code: 'NETWORK' } } });
  });
});
