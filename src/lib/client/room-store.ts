import { readMention, resolveRoute } from '@/lib/orchestrator/router';
import { exportThread, type ExportedFile, type ExportFormat } from '@/lib/storage/export';
import { MemoryStorage } from '@/lib/storage/memory';
import type { RoomStorage } from '@/lib/storage/storage';
import type { AgentId } from '@/types/agents';
import type { DeepConfirmation, ProviderStatus, PublicConfig, UsageReport } from '@/types/api';
import type { AppSettings, DraftFile, Thread, Turn, TurnStatus } from '@/types/chat';
import type { SafeError, SequencedEvent, UsageSnapshot } from '@/types/run';
import { ApiFailure, OFFLINE, type RoomApi } from './api';
import { followRun, type FollowResult } from './follow-run';
import { newId } from './id';
import { buildRequest } from './request';
import { DEFAULT_SETTINGS, modelsInUse } from './settings';
import { beginAttempt, endRun, newRun, reduceRun } from './turn-state';

export type TurnConnection = 'sending' | 'live' | 'reconnecting' | 'stopping';

export interface RoomState {
  ready: boolean;
  /** "unavailable": conversations are lost when the tab closes. */
  storage: 'ok' | 'unavailable';
  /** Most recently used first. */
  threads: Thread[];
  /** Null while a new conversation has no command yet. */
  threadId: string | null;
  /** Turns of the open conversation, oldest first. */
  turns: Turn[];
  /** One entry per command that is being worked on. */
  connections: Record<string, TurnConnection>;
  settings: AppSettings;
  providers: Record<AgentId, ProviderStatus | null>;
  checkingStatus: boolean;
  usage: UsageSnapshot | null;
  report: UsageReport | null;
  reportError: SafeError | null;
  askingPrice: boolean;
  confirmation: DeepConfirmation | null;
  signedOut: boolean;
}

interface Dependencies {
  config: PublicConfig;
  api: RoomApi;
  openStorage: () => Promise<RoomStorage>;
  pause?: (attempt: number, signal: AbortSignal) => Promise<void>;
}

/** A command that is on its way to becoming a turn. Files are null when they are already stored. */
interface Draft {
  turn: Turn;
  files: readonly DraftFile[] | null;
}

/** A DEEP REVIEW waiting for a yes or no to its price. */
interface Question {
  draft: Draft;
  answer: (yes: boolean) => void;
}

interface Work {
  turn: Turn;
  /** Kept at hand, in case they could not be stored. */
  readonly files: Draft['files'];
  readonly controller: AbortController;
  stopRequested: boolean;
  /** The conversation was deleted; nothing may be shown or saved any more. */
  discarded: boolean;
}

/** Text arrives many times per second; redrawing this often is plenty for the eye. */
const PAINT_MS = 80;

const LOST: SafeError = {
  code: 'RUN_NOT_FOUND',
  message: 'Server kehilangan proses ini, mungkin karena dimulai ulang. Langkah yang sudah selesai tetap tersimpan.',
  retryable: true,
};
const STOP_UNCONFIRMED: SafeError = {
  code: 'RUN_NOT_FOUND',
  message: 'Server tidak menemukan proses ini, jadi penghentiannya tidak bisa dipastikan. Proses di server berakhir sendiri paling lambat setelah batas waktunya.',
  retryable: true,
};
const FILES_GONE: SafeError = {
  code: 'INVALID_REQUEST',
  message: 'Lampiran perintah ini sudah tidak ada di browser. Kirim ulang perintahnya bersama lampirannya.',
  retryable: false,
};
const APP_ERROR: SafeError = { code: 'INTERNAL', message: 'Terjadi kesalahan di aplikasi. Coba lanjutkan.', retryable: true };

const now = () => new Date().toISOString();

function titleOf(command: string): string {
  const line = readMention(command).command.split('\n')[0]!.trim();
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line;
}

/** Holds everything the app knows and does; the components only draw it. */
export class RoomStore {
  private state: RoomState;
  private readonly listeners = new Set<() => void>();
  private storage: RoomStorage = new MemoryStorage();
  private readonly working = new Map<string, Work>();
  private readonly unpainted = new Map<string, Turn>();
  private paintTimer: ReturnType<typeof setTimeout> | null = null;
  private question: Question | null = null;
  /** Counts openings, so an opening that was overtaken by close() does nothing more. */
  private opening = 0;

  constructor(private readonly deps: Dependencies) {
    this.state = {
      ready: false,
      storage: 'ok',
      threads: [],
      threadId: null,
      turns: [],
      connections: {},
      settings: DEFAULT_SETTINGS,
      providers: { claude: null, gemini: null },
      checkingStatus: false,
      usage: null,
      report: null,
      reportError: null,
      askingPrice: false,
      confirmation: null,
      signedOut: false,
    };
  }

  readonly getState = (): RoomState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(change: Partial<RoomState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of [...this.listeners]) listener();
  }

  // Life cycle -------------------------------------------------------------

  async start(): Promise<void> {
    const opening = (this.opening += 1);
    let kept: RoomState['storage'] = 'ok';
    const storage = await this.deps.openStorage().catch(() => {
      kept = 'unavailable';
      return new MemoryStorage();
    });
    if (opening !== this.opening) return storage.close();
    this.storage = storage;
    const settings = { ...DEFAULT_SETTINGS, ...(await storage.readSettings()) };
    const threads = await storage.listThreads();
    const last = threads.find((thread) => thread.id === settings.lastThreadId)?.id ?? null;
    const turns = last ? await this.turnsOf(last) : [];
    if (opening !== this.opening) return;
    this.set({ ready: true, storage: kept, settings, threads, threadId: last, turns });
    await this.resumeWork();
  }

  /** Stops listening. The server keeps working, and the next start picks its results up. */
  close(): void {
    this.opening += 1;
    for (const work of this.working.values()) work.controller.abort();
    this.working.clear();
    if (this.paintTimer) clearTimeout(this.paintTimer);
    this.paintTimer = null;
    this.storage.close();
  }

  private async resumeWork(): Promise<void> {
    for (const turn of await this.storage.runningTurns()) {
      if (this.working.has(turn.id)) continue;
      if (turn.run.yielded) await this.nextAttempt(turn, true);
      else void this.work({ turn, files: null }, 'resume', true);
    }
  }

  // Conversations ----------------------------------------------------------

  /** Stored turns, with the current state of those being worked on. */
  private async turnsOf(threadId: string): Promise<Turn[]> {
    return (await this.storage.listTurns(threadId)).map((turn) => this.working.get(turn.id)?.turn ?? turn);
  }

  /** Opens a conversation, or an empty new one. */
  async openThread(id: string | null): Promise<void> {
    this.set({ threadId: id, turns: [] });
    void this.updateSettings({ lastThreadId: id });
    if (id === null) return;
    const turns = await this.turnsOf(id);
    // Diaz may have opened another one in the meantime.
    if (this.state.threadId === id) this.set({ turns });
  }

  async updateThread(id: string, change: Partial<Pick<Thread, 'title' | 'notes' | 'summary'>>): Promise<void> {
    const thread = this.state.threads.find((item) => item.id === id);
    if (!thread) return;
    const next = { ...thread, ...change };
    this.set({ threads: this.state.threads.map((item) => (item.id === id ? next : item)) });
    await this.keep(() => this.storage.saveThread(next));
  }

  async deleteThread(id: string): Promise<void> {
    for (const work of this.working.values()) {
      if (work.turn.threadId !== id) continue;
      work.discarded = true;
      void this.stop(work.turn.id);
    }
    const threads = this.state.threads.filter((thread) => thread.id !== id);
    this.set({ threads, ...(this.state.threadId === id ? { threadId: null, turns: [] } : {}) });
    await this.keep(() => this.storage.deleteThread(id));
  }

  async exportThread(id: string, format: ExportFormat): Promise<ExportedFile | null> {
    const thread = this.state.threads.find((item) => item.id === id);
    return thread ? exportThread(thread, await this.turnsOf(id), format, new Date()) : null;
  }

  // Commands ---------------------------------------------------------------

  /** Returns false when nothing was sent, so the composer keeps the text. */
  async send(command: string, files: readonly DraftFile[] = []): Promise<boolean> {
    const { mode, agent } = this.state.settings;
    const route = resolveRoute({ text: command, mode, agent, available: this.deps.config.configured });
    if (!route.command) return false;
    const turn: Turn = {
      id: newId(),
      threadId: this.state.threadId ?? newId(),
      createdAt: now(),
      command: command.trim(),
      mode,
      agent,
      files: files.map(({ id, kind, name, mime, size }) => ({ id, kind, name, mime, size })),
      run: newRun(newId(), route.mode, route.agent),
    };
    if (route.mode === 'deep') return this.askPrice({ turn, files });
    await this.begin({ turn, files }, false);
    return true;
  }

  /** Retries what failed, or continues what was stopped. Finished steps are not paid for again. */
  async continueTurn(turnId: string): Promise<void> {
    const turn = this.state.turns.find((item) => item.id === turnId);
    if (!turn || this.working.has(turnId)) return;
    const started = turn.run.plan.length > 0;
    if (turn.run.mode === 'deep' && !started) {
      await this.askPrice({ turn: { ...turn, run: beginAttempt(turn.run, newId()) }, files: null });
    } else {
      await this.nextAttempt(turn, started);
    }
  }

  async confirmDeep(): Promise<void> {
    const { question } = this;
    if (!question) return;
    this.closeQuestion();
    await this.begin(question.draft, true);
    question.answer(true);
  }

  declineDeep(): void {
    const { question } = this;
    this.closeQuestion();
    question?.answer(false);
  }

  private closeQuestion(): void {
    this.question = null;
    this.set({ confirmation: null });
  }

  /**
   * The server answers an unconfirmed DEEP REVIEW with its price instead of starting it.
   * Resolves once Diaz has decided: true when the command is in the conversation.
   */
  private async askPrice(draft: Draft): Promise<boolean> {
    this.set({ askingPrice: true });
    try {
      const response = await this.deps.api.startRun(await this.requestFor(draft, false), new AbortController().signal);
      await response.body?.cancel();
      throw new Error('The server started a DEEP REVIEW without confirmation');
    } catch (error) {
      if (error instanceof ApiFailure && error.confirmation) {
        const { confirmation } = error;
        return new Promise((answer) => {
          this.question = { draft, answer };
          this.set({ confirmation });
        });
      }
      await this.place(draft);
      await this.end(draft.turn, 'failed', this.explain(error));
      return true;
    } finally {
      this.set({ askingPrice: false });
    }
  }

  private async begin(draft: Draft, deepConfirmed: boolean): Promise<void> {
    await this.place(draft);
    void this.work(draft, 'start', deepConfirmed);
  }

  private async nextAttempt(turn: Turn, deepConfirmed: boolean): Promise<void> {
    const next = { ...turn, run: beginAttempt(turn.run, newId()) };
    this.show(next);
    await this.keep(() => this.storage.saveTurn(next));
    void this.work({ turn: next, files: null }, 'start', deepConfirmed);
  }

  /** Puts a turn on the screen and into storage, together with its conversation and files. */
  private async place({ turn, files }: Draft): Promise<void> {
    const known = this.state.threads.find((thread) => thread.id === turn.threadId);
    const thread: Thread = known
      ? { ...known, updatedAt: now() }
      : { id: turn.threadId, title: titleOf(turn.command), createdAt: turn.createdAt, updatedAt: turn.createdAt, notes: [] };
    const change: Partial<RoomState> = { threads: [thread, ...this.state.threads.filter((item) => item.id !== thread.id)] };
    if (!known && this.state.threadId === null) change.threadId = thread.id;
    if ((change.threadId ?? this.state.threadId) === thread.id) {
      change.turns = [...this.state.turns.filter((item) => item.id !== turn.id), turn];
    }
    this.set(change);
    void this.updateSettings({ lastThreadId: this.state.threadId });
    await this.keep(async () => {
      await this.storage.saveThread(thread);
      await this.storage.saveTurn(turn);
      if (files?.length) await this.storage.saveFiles(files.map((file) => ({ ...file, turnId: turn.id, threadId: turn.threadId })));
    });
  }

  private async requestFor({ turn, files }: Draft, deepConfirmed: boolean) {
    const turns = turn.threadId === this.state.threadId ? this.state.turns : await this.turnsOf(turn.threadId);
    const attached = files ?? (await this.storage.filesOf(turn.id));
    if (attached.length < turn.files.length) throw new ApiFailure(FILES_GONE, 400);
    return buildRequest({
      turn,
      thread: this.state.threads.find((thread) => thread.id === turn.threadId),
      earlier: turns.filter((item) => item.id !== turn.id && item.createdAt < turn.createdAt),
      files: attached,
      settings: this.state.settings,
      config: this.deps.config,
      deepConfirmed,
    });
  }

  // Following the server ---------------------------------------------------

  /** Stays with a command until it has an outcome, including hand-overs of hosts with a time limit. */
  private async work({ turn, files }: Draft, how: 'start' | 'resume', deepConfirmed: boolean): Promise<void> {
    const work: Work = { turn, files, controller: new AbortController(), stopRequested: false, discarded: false };
    this.working.set(turn.id, work);
    this.connect(work, how === 'start' ? 'sending' : 'reconnecting');
    try {
      let result = await this.follow(work, how, deepConfirmed);
      while (result === 'yielded' && !work.stopRequested) {
        work.turn = { ...work.turn, run: beginAttempt(work.turn.run, newId()) };
        await this.keep(() => this.storage.saveTurn(work.turn));
        result = await this.follow(work, 'start', true);
      }
      if (result === 'yielded') await this.conclude(work, 'stopped');
      if (result === 'lost') await this.conclude(work, 'interrupted', LOST);
      if (result === 'never_arrived') await this.conclude(work, 'failed', OFFLINE);
    } catch (error) {
      const reason = this.explain(error);
      // The run goes on without us; after signing in again it is picked up where it was left.
      if (reason.code === 'AUTH_REQUIRED' && work.turn.run.lastSeq > 0) return;
      await this.conclude(work, error instanceof ApiFailure ? 'failed' : 'interrupted', reason);
    } finally {
      if (this.working.get(turn.id) === work) {
        this.working.delete(turn.id);
        this.disconnect(turn.id);
        // The connection light must not stay green next to an agent that just failed.
        const { status, steps } = work.turn.run;
        const failed = Object.values(steps).some((view) => view.status === 'failed');
        if (failed && (status === 'partial' || status === 'failed')) void this.refreshStatus(true);
      }
    }
  }

  private async follow(work: Work, how: 'start' | 'resume', deepConfirmed: boolean): Promise<FollowResult> {
    const { api, pause } = this.deps;
    const { signal } = work.controller;
    const { runId, lastSeq } = work.turn.run;
    const resume = (after: number) => api.resumeRun(runId, after, signal);
    const request = how === 'start' ? await this.requestFor(work, deepConfirmed) : null;
    return followRun({
      open: () => (request ? api.startRun(request, signal) : resume(lastSeq)),
      resume,
      after: lastSeq,
      onEvent: (event) => this.receive(work, event),
      onConnection: (state) => {
        if (!work.stopRequested) this.connect(work, state);
        else if (state === 'live') void this.requestStop(work);
      },
      signal,
      ...(pause ? { pause } : {}),
    });
  }

  private receive(work: Work, event: SequencedEvent): void {
    if (event.seq <= work.turn.run.lastSeq) return;
    work.turn = { ...work.turn, run: reduceRun(work.turn.run, event) };
    if (event.type === 'usage') this.learnUsage(event.snapshot);
    if (work.discarded) return;
    if (event.type === 'context.updated') void this.updateThread(work.turn.threadId, { summary: event.summary });
    const { turn } = work;
    if (event.type === 'step.delta') {
      this.show(turn, 'soon');
    } else {
      this.show(turn);
      void this.keep(() => this.storage.saveTurn(turn));
    }
  }

  async stop(turnId: string): Promise<void> {
    const work = this.working.get(turnId);
    if (!work || work.stopRequested) return;
    const connection = this.state.connections[turnId];
    work.stopRequested = true;
    this.connect(work, 'stopping');
    // While the command is still being sent there is nothing to stop yet; it follows once the server has answered.
    if (connection !== 'sending') await this.requestStop(work);
  }

  private async requestStop(work: Work): Promise<void> {
    try {
      const answer = await this.deps.api.stopRun(work.turn.run.runId);
      if (answer !== 'unknown') return;
      work.controller.abort();
      await this.conclude(work, 'interrupted', STOP_UNCONFIRMED);
    } catch (error) {
      // Without a connection the request is repeated as soon as the stream is back.
      if (error instanceof ApiFailure) this.explain(error);
    }
  }

  private conclude(work: Work, status: TurnStatus, error?: SafeError): Promise<void> {
    if (work.discarded) return Promise.resolve();
    work.turn = { ...work.turn, run: endRun(work.turn.run, status, error, now()) };
    return this.end(work.turn, null);
  }

  private async end(turn: Turn, status: TurnStatus | null, error?: SafeError): Promise<void> {
    const ended = status ? { ...turn, run: endRun(turn.run, status, error, now()) } : turn;
    this.show(ended);
    await this.keep(() => this.storage.saveTurn(ended));
  }

  private explain(error: unknown): SafeError {
    if (error instanceof ApiFailure) {
      if (error.safe.code === 'AUTH_REQUIRED') this.set({ signedOut: true });
      return error.safe;
    }
    if (error instanceof TypeError && /fetch|network|HTTP \d|load failed/i.test(error.message)) return OFFLINE;
    globalThis.reportError?.(error);
    return APP_ERROR;
  }

  // Drawing and saving -----------------------------------------------------

  private show(turn: Turn, when: 'now' | 'soon' = 'now'): void {
    this.unpainted.set(turn.id, turn);
    if (when === 'soon') {
      this.paintTimer ??= setTimeout(() => this.paint(), PAINT_MS);
    } else {
      this.paint();
    }
  }

  private paint(): void {
    if (this.paintTimer) clearTimeout(this.paintTimer);
    this.paintTimer = null;
    const turns = this.state.turns.map((turn) => this.unpainted.get(turn.id) ?? turn);
    this.unpainted.clear();
    this.set({ turns });
  }

  private connect(work: Work, connection: TurnConnection): void {
    if (work.discarded) this.disconnect(work.turn.id);
    else this.set({ connections: { ...this.state.connections, [work.turn.id]: connection } });
  }

  private disconnect(turnId: string): void {
    const { [turnId]: _gone, ...connections } = this.state.connections;
    this.set({ connections });
  }

  /** A full or blocked storage must not break the conversation that is going on. */
  private async keep(save: () => Promise<void>): Promise<void> {
    try {
      await save();
    } catch {
      if (this.state.storage === 'ok') this.set({ storage: 'unavailable' });
    }
  }

  // Settings, status and usage ---------------------------------------------

  async updateSettings(change: Partial<AppSettings>): Promise<void> {
    const settings = { ...this.state.settings, ...change };
    this.set({ settings });
    await this.keep(() => this.storage.saveSettings(settings));
  }

  private learnUsage(usage: UsageSnapshot): void {
    this.set({ usage });
    const { day, dayUsd, month, monthUsd } = usage;
    void this.updateSettings({ known: { day, dayUsd, month, monthUsd } });
  }

  async refreshUsage(): Promise<void> {
    try {
      const report = await this.deps.api.readUsage(this.state.settings);
      this.set({ report, reportError: null });
      this.learnUsage(report.snapshot);
    } catch (error) {
      this.set({ reportError: this.explain(error) });
    }
  }

  async refreshStatus(refresh: boolean): Promise<void> {
    this.set({ checkingStatus: true });
    const models = modelsInUse(this.state.settings, this.deps.config);
    try {
      const [claude, gemini] = await this.deps.api.readStatus(models, refresh);
      this.set({ providers: { claude: claude ?? null, gemini: gemini ?? null } });
    } catch (error) {
      const failed = { state: 'error' as const, error: this.explain(error), checkedAt: now() };
      this.set({
        providers: {
          claude: { ...failed, agent: 'claude', model: models.claudeMain },
          gemini: { ...failed, agent: 'gemini', model: models.geminiMain },
        },
      });
    } finally {
      this.set({ checkingStatus: false });
    }
  }

  /** Ends the session of this browser. The conversations stay in it. */
  async signOut(): Promise<void> {
    await this.deps.api.signOut();
  }

  /** Throws an ApiFailure with the reason when the passcode is not accepted. */
  async signIn(passcode: string): Promise<void> {
    await this.deps.api.signIn(passcode);
    this.set({ signedOut: false });
    await this.resumeWork();
  }
}
