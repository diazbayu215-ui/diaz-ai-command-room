import 'server-only';
import type { ServerConfig } from '@/config/env';
import { findModel } from '@/config/models';
import type { AgentTeam } from '@/lib/agents';
import { AGENT_NAMES, providerSafeError } from '@/lib/agents/errors';
import { isProviderError, type AgentProvider, type PromptPart } from '@/lib/agents/provider';
import { formatUsd } from '@/lib/format';
import { logError } from '@/lib/security/log';
import { addUsage, costOf } from '@/lib/usage/cost';
import { attachmentTokens, estimateRun, estimateTokens } from '@/lib/usage/estimate';
import type { BudgetView, Refusal, Reservation, UsageLedger } from '@/lib/usage/ledger';
import type { AgentId, Effort, RunMode } from '@/types/agents';
import type { DeepConfirmation } from '@/types/api';
import type {
  Collaboration,
  ContextTurn,
  CostEstimate,
  ErrorCode,
  ModelUsage,
  RunEvent,
  RunOutcome,
  RunRequest,
  SafeError,
  StepId,
  StepResult,
  StepUsage,
} from '@/types/run';
import { BRIEF_INSTRUCTION, BRIEF_SCHEMA, BRIEF_SYSTEM, heuristicBrief, parseBrief } from './brief';
import { sharedText, stepInstruction } from './collaboration';
import { foldedExcerpt, renderContext, splitHistory, SUMMARY_SYSTEM, summaryInstruction } from './context';
import { DeltaWriter } from './delta-writer';
import { budgetOf, ownerOf, planSteps, stagesOf } from './plan';
import { systemPrompt } from './roles';
import { looksLikeResearch, resolveRoute, type Route } from './router';
import { DissentSplitter, separateDissent } from './synthesis';

const AGENTS: readonly AgentId[] = ['claude', 'gemini'];
const UTILITY_TIMEOUT_MS = 20_000;
/** Room for the brief and the date line that are added to the shared text later. */
const SHARED_OVERHEAD_TOKENS = 2_000;

const DEFAULT_EFFORT: Record<RunMode, Effort> = { quick: 'low', single: 'medium', team: 'medium', deep: 'high' };

export interface RunDeps {
  config: ServerConfig;
  agents: AgentTeam;
  ledger: UsageLedger;
  now?: () => Date;
}

type Refused = { ok: false; error: SafeError; confirmation?: DeepConfirmation };

const INTERNAL: SafeError = { code: 'INTERNAL', message: 'Terjadi kesalahan di server. Rinciannya ada di log server.', retryable: true };

const refuse = (code: ErrorCode, message: string, retryable = false): Refused => ({ ok: false, error: { code, message, retryable } });

export interface Draft {
  route: Route;
  plan: StepId[];
  estimate: CostEstimate;
  effort: Effort;
  /** Results that are still valid, so their steps are not repeated. */
  prior: Map<StepId, StepResult>;
  history: { recent: ContextTurn[]; older: ContextTurn[] };
  utilityAgents: AgentId[];
}

/** Works out what a request would do and cost. Calls nobody and spends nothing. */
export function draftRun(request: RunRequest, config: ServerConfig): { ok: true; draft: Draft } | Refused {
  const available: Record<AgentId, boolean> = {
    claude: config.demo || config.keys.claude !== null,
    gemini: config.demo || config.keys.gemini !== null,
  };
  const route = resolveRoute({ text: request.command, mode: request.mode, agent: request.agent, available });
  if (!route.command) return refuse('INVALID_REQUEST', 'Tulis perintahnya dulu.');

  const wanted: readonly AgentId[] = route.agent === 'auto' ? AGENTS : [route.agent];
  if (!wanted.some((agent) => available[agent])) return { ok: false, error: providerSafeError(wanted[0]!, 'NOT_CONFIGURED') };

  const { models, maxOutputTokens, search } = request.settings;
  for (const [slot, id] of Object.entries(models)) {
    const provider: AgentId = slot.startsWith('claude') ? 'claude' : 'gemini';
    if (findModel(id, config)?.provider !== provider) {
      return refuse('MODEL_NOT_FOUND', `Model ${AGENT_NAMES[provider]} “${id.slice(0, 60)}” tidak ada di daftar server. Pilih model lain di Pengaturan.`);
    }
  }

  const history = splitHistory(request.context);
  const plan = planSteps(route.mode, route.agent);
  // Demo text must never flow into a real answer, nor the other way round.
  const prior = new Map(
    request.prior.filter((result) => plan.includes(result.step) && result.demo === config.demo).map((result) => [result.step, result]),
  );
  if (history.older.length > 0) plan.unshift('context');

  const utilityAgents = AGENTS.filter((agent) => available[agent]);
  const recentTokens = estimateTokens(
    renderContext({ summary: request.context.summary?.text ?? '', recent: history.recent, preferences: request.context.preferences, notes: request.context.notes }),
  );
  const estimate = estimateRun(
    {
      plan,
      models,
      maxOutputTokens,
      fast: route.mode === 'quick',
      searchPossible: search !== 'off',
      sharedTokens:
        SHARED_OVERHEAD_TOKENS +
        recentTokens +
        estimateTokens(request.command) +
        request.attachments.reduce((sum, attachment) => sum + attachmentTokens(attachment), 0),
      prior: Object.fromEntries([...prior].map(([step, result]) => [step, estimateTokens(result.text)])),
      utilityAgents,
      extraTokens: { context: history.older.reduce((sum, turn) => sum + estimateTokens(turn.command + turn.answer), 0) },
    },
    config,
  );

  return {
    ok: true,
    draft: {
      route,
      plan,
      estimate,
      effort: request.settings.effort === 'auto' ? DEFAULT_EFFORT[route.mode] : request.settings.effort,
      prior,
      history,
      utilityAgents,
    },
  };
}

function budgetRefusal(refusal: Refusal, maxUsd: number): Refused {
  const { snapshot, period, availableUsd } = refusal;
  const limit = period === 'day' ? snapshot.dayLimitUsd : snapshot.monthLimitUsd;
  const name = period === 'day' ? 'harian' : 'bulanan';
  const used = period === 'day' ? snapshot.dayUsd : snapshot.monthUsd;
  return refuse(
    'BUDGET_EXCEEDED',
    used >= limit
      ? `Batas ${name} ${formatUsd(limit)} sudah tercapai. Tidak ada yang dikirim ke AI.`
      : `Perintah ini bisa memakan sampai ${formatUsd(maxUsd)}, sedangkan sisa batas ${name} (${formatUsd(limit)}) tinggal ${formatUsd(availableUsd)}. Pakai mode QUICK, kecilkan maksimal token, atau naikkan batas.`,
  );
}

const budgetViewOf = (request: RunRequest): BudgetView => ({ limits: request.limits, known: request.clientUsage });

/** DEEP REVIEW is the expensive mode, so Diaz sees its price before anything is sent. */
async function askForConfirmation(request: RunRequest, { config, ledger }: RunDeps, { estimate }: Draft): Promise<Refused> {
  const { snapshot, averages } = await ledger.report(budgetViewOf(request));
  return {
    ...refuse('DEEP_CONFIRMATION_REQUIRED', `DEEP REVIEW bisa memakan sampai ${formatUsd(estimate.maxUsd)}. Setujui estimasinya dulu.`),
    confirmation: { estimate, average: averages.deep ?? null, snapshot, demo: config.demo },
  };
}

export type Preparation =
  | Refused
  | {
      ok: true;
      execute: (emit: (event: RunEvent) => void, signal: AbortSignal) => Promise<void>;
      /** Gives the reserved budget back when the run never starts. */
      abandon: () => void;
    };

/** Checks everything that can be checked before money is spent, and sets the worst case aside. */
export async function prepareRun(request: RunRequest, deps: RunDeps): Promise<Preparation> {
  const { config, ledger } = deps;
  const drafted = draftRun(request, config);
  if (!drafted.ok) return drafted;
  const { draft } = drafted;
  const needsConfirmation = draft.route.mode === 'deep' && !request.deepConfirmed;
  if (config.demo) {
    return needsConfirmation
      ? askForConfirmation(request, deps, draft)
      : { ok: true, execute: (emit, signal) => new Run(request, deps, draft, null, emit, signal).execute(), abandon: () => undefined };
  }

  if (draft.estimate.unpricedModels.length > 0 && !config.allowUnpriced) {
    return refuse(
      'UNPRICED_MODEL',
      `Harga ${draft.estimate.unpricedModels.join(', ')} belum diatur, jadi biayanya tidak bisa dijaga. Isi MODEL_PRICES_JSON di server atau pilih model lain.`,
    );
  }

  let reservation: Reservation | Refusal;
  try {
    reservation = await ledger.reserve(draft.estimate.maxUsd, budgetViewOf(request));
  } catch (error) {
    logError('usage store', error);
    return refuse('INTERNAL', 'Catatan biaya tidak dapat dibaca, jadi batas anggaran tidak bisa dijaga. Tidak ada yang dikirim ke AI.', true);
  }
  if (!reservation.ok) return budgetRefusal(reservation, draft.estimate.maxUsd);
  if (needsConfirmation) {
    reservation.release();
    return askForConfirmation(request, deps, draft);
  }
  const held = reservation;
  return {
    ok: true,
    execute: (emit, signal) => new Run(request, deps, draft, held, emit, signal).execute(),
    abandon: () => held.release(),
  };
}

/** One command on its way through the plan. */
class Run {
  private readonly results: Map<StepId, StepResult>;
  private readonly began = Date.now();
  private stagesDone = 0;
  private costUsd = 0;
  private context: string;

  constructor(
    private readonly request: RunRequest,
    private readonly deps: RunDeps,
    private readonly draft: Draft,
    private readonly reservation: Reservation | null,
    private readonly emit: (event: RunEvent) => void,
    private readonly signal: AbortSignal,
  ) {
    this.results = new Map(draft.prior);
    this.context = this.renderBackground(request.context.summary?.text ?? '');
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async execute(): Promise<void> {
    const { draft, request, deps } = this;
    this.emit({
      type: 'run.started',
      runId: request.runId,
      mode: draft.route.mode,
      agent: draft.route.agent,
      plan: draft.plan,
      demo: deps.config.demo,
      ...(draft.route.reason ? { routingReason: draft.route.reason } : {}),
      estimate: draft.estimate,
      at: this.now().toISOString(),
    });
    try {
      for (const stage of stagesOf(draft.plan)) {
        const todo = stage.filter((step) => !this.results.has(step));
        if (todo.length === 0) continue;
        if (this.signal.aborted) break;
        if (this.shouldHandOver()) {
          this.emit({ type: 'run.yielded', costUsd: this.costUsd, at: this.now().toISOString() });
          return;
        }
        const succeeded = await Promise.all(todo.map((step) => this.runStep(step)));
        this.stagesDone += 1;
        if (succeeded.includes(false)) break;
      }
      this.finish();
    } catch (error) {
      logError('run', error);
      this.finish(INTERNAL);
    } finally {
      this.reservation?.release();
    }
  }

  private finish(error?: SafeError): void {
    const { plan } = this.draft;
    const needed = AGENTS.filter((agent) => plan.some((step) => ownerOf(step) === agent));
    const delivered = needed.filter((agent) => [...this.results.keys()].some((step) => ownerOf(step) === agent));
    const complete = !error && this.results.has(plan.at(-1)!);
    const outcome: RunOutcome = complete ? 'completed' : this.signal.aborted ? 'stopped' : delivered.length > 0 ? 'partial' : 'failed';
    const collaboration: Collaboration = delivered.length === 2 ? 'both' : delivered.length === 1 ? 'single' : 'none';
    this.emit({
      type: 'run.finished',
      outcome,
      collaboration,
      missing: needed.filter((agent) => !delivered.includes(agent)),
      costUsd: this.costUsd,
      ...(error ? { error } : {}),
      at: this.now().toISOString(),
    });
  }

  private remainingMs(): number {
    const limit = this.deps.config.runDeadlineMs;
    return limit > 0 ? limit - (Date.now() - this.began) : Infinity;
  }

  /**
   * Better to stop between two steps than to be cut off in the middle of one. The next step gets its full
   * time, or at least half of what the host allows; a new request costs next to nothing.
   */
  private shouldHandOver(): boolean {
    const { runDeadlineMs, stepTimeoutMs } = this.deps.config;
    return this.stagesDone > 0 && this.remainingMs() < Math.min(stepTimeoutMs, runDeadlineMs / 2);
  }

  /** Never throws: a bug in one step must not cut off the agent that works next to it. */
  private async runStep(step: StepId): Promise<boolean> {
    try {
      if (step === 'context') return await this.summariseHistory();
      if (step === 'brief') return await this.writeBrief();
      return await this.askAgent(step);
    } catch (error) {
      logError(step, error);
      return this.fail(step, INTERNAL);
    }
  }

  private get brief() {
    return this.results.get('brief')?.brief;
  }

  private renderBackground(summary: string): string {
    const { preferences, notes } = this.request.context;
    return renderContext({ summary, recent: this.draft.history.recent, preferences, notes });
  }

  private shared(): string {
    return sharedText({
      command: this.draft.route.command,
      context: this.context,
      now: this.now(),
      timezone: this.deps.config.budget.timezone,
      attachments: this.request.attachments.map((attachment) => attachment.name),
      brief: this.brief,
    });
  }

  private mayUseSearch(agent: AgentId): boolean {
    const { search } = this.request.settings;
    if (agent !== 'gemini' || search === 'off') return false;
    return search === 'on' || (this.brief?.needsSearch ?? looksLikeResearch(this.draft.route.command));
  }

  private budgetFor(step: StepId, utilityAgent: AgentId) {
    const { settings } = this.request;
    const budget = budgetOf(step, {
      models: settings.models,
      maxOutputTokens: settings.maxOutputTokens,
      fast: this.draft.route.mode === 'quick',
      utilityAgent,
    });
    const cap = findModel(budget.model, this.deps.config)?.maxOutputTokens ?? budget.maxOutputTokens;
    return { ...budget, maxOutputTokens: Math.min(budget.maxOutputTokens, cap) };
  }

  /** One agent's contribution, streamed to the room as it is written. */
  private async askAgent(step: StepId): Promise<boolean> {
    const { config } = this.deps;
    const budget = this.budgetFor(step, 'claude');
    const agent = budget.provider;
    const provider = this.deps.agents[agent];
    const startedAt = this.now();
    this.emit({ type: 'step.started', step, owner: agent, model: budget.model, demo: config.demo, at: startedAt.toISOString() });
    if (!provider) return this.fail(step, providerSafeError(agent, 'NOT_CONFIGURED'));

    const writer = new DeltaWriter((text) => this.emit({ type: 'step.delta', step, text }));
    const splitter = step === 'claude.final' ? new DissentSplitter() : null;
    const began = Date.now();
    try {
      const answer = await provider.run({
        step,
        model: budget.model,
        system: systemPrompt(agent, this.request.settings.instructions[agent]),
        parts: this.partsFor(step),
        effort: this.draft.effort,
        maxOutputTokens: budget.maxOutputTokens,
        search: this.mayUseSearch(agent),
        signal: this.signal,
        timeoutMs: Math.max(1_000, Math.min(config.stepTimeoutMs, this.remainingMs() - 5_000)),
        onActivity: (phase, detail) => this.emit({ type: 'step.activity', step, phase, ...(detail ? { detail } : {}) }),
        onText: (text) => writer.push(splitter ? splitter.push(text) : text),
      });
      if (splitter) writer.push(splitter.finish().rest);
      writer.flush();
      const { text, dissent } = splitter ? separateDissent(answer.text) : { text: answer.text.trim(), dissent: undefined };
      const usage = await this.account(step, agent, answer.usage, false);
      this.complete({
        step,
        owner: agent,
        text,
        model: answer.model,
        requestedModel: budget.model,
        demo: provider.demo,
        startedAt: startedAt.toISOString(),
        durationMs: Date.now() - began,
        finish: answer.finish,
        usage,
        sources: answer.sources,
        searchQueries: answer.searchQueries,
        ...(answer.searchSuggestions ? { searchSuggestions: answer.searchSuggestions } : {}),
        notices: answer.notices,
        ...(dissent ? { dissent } : {}),
      });
      await this.publishUsage();
      return true;
    } catch (error) {
      writer.flush();
      if (!isProviderError(error)) throw error;
      const usage = error.usage.length > 0 ? await this.account(step, agent, error.usage, error.estimated) : undefined;
      this.fail(step, error.safe, usage);
      if (usage) await this.publishUsage();
      return false;
    }
  }

  private partsFor(step: StepId): PromptPart[] {
    const { plan, route } = this.draft;
    // Claude reads the same opening in several steps; marking it lets those steps pay the cache price.
    const reusable = plan.filter((id) => ownerOf(id) === 'claude').length > 1 && ownerOf(step) === 'claude';
    return [
      ...this.request.attachments.map((attachment): PromptPart => ({ type: 'attachment', attachment })),
      { type: 'text', text: this.shared(), ...(reusable ? { reusable } : {}) },
      { type: 'text', text: stepInstruction(step, { plan, mode: route.mode, brief: this.brief, results: this.results }) },
    ];
  }

  private complete(result: StepResult): void {
    this.results.set(result.step, result);
    this.emit({ type: 'step.completed', step: result.step, result });
  }

  private fail(step: StepId, error: SafeError, usage?: StepUsage): false {
    this.emit({ type: 'step.failed', step, error, ...(usage ? { usage } : {}), at: this.now().toISOString() });
    return false;
  }

  /** Books what a call cost, one entry per billed model. */
  private async account(step: StepId, agent: AgentId, calls: readonly ModelUsage[], estimated: boolean): Promise<StepUsage> {
    const { config, ledger } = this.deps;
    const total: StepUsage = { ...addUsage(calls), ...costOf(calls, config), estimated };
    this.costUsd += total.costUsd;
    if (config.demo) return total;
    for (const { model, ...tokens } of calls) {
      await ledger.record(
        {
          ...tokens,
          ...costOf([{ model, ...tokens }], config),
          estimated,
          turnId: this.request.turnId,
          mode: this.draft.route.mode,
          step,
          agent,
          model,
        },
        this.reservation ?? undefined,
      );
    }
    return total;
  }

  private async publishUsage(): Promise<void> {
    if (this.deps.config.demo) return;
    try {
      this.emit({ type: 'usage', snapshot: await this.deps.ledger.snapshot(budgetViewOf(this.request)) });
    } catch (error) {
      logError('usage store', error);
    }
  }

  /**
   * Small helper jobs go to a cheap model. When one provider fails, the other one gets the job;
   * null means that neither produced something usable.
   */
  private async askUtility<T>(
    step: 'brief' | 'context',
    prompt: { system: string; text: string; jsonSchema?: Record<string, unknown> },
    accept: (text: string) => T | null,
  ): Promise<{ value: T; result: StepResult } | null> {
    for (const agent of this.draft.utilityAgents) {
      const provider: AgentProvider | null = this.deps.agents[agent];
      if (!provider) continue;
      const budget = this.budgetFor(step, agent);
      const startedAt = this.now();
      const began = Date.now();
      this.emit({ type: 'step.started', step, owner: 'system', model: budget.model, demo: provider.demo, at: startedAt.toISOString() });
      try {
        const answer = await provider.run({
          step,
          model: budget.model,
          system: prompt.system,
          parts: [{ type: 'text', text: prompt.text }],
          effort: 'low',
          maxOutputTokens: budget.maxOutputTokens,
          ...(prompt.jsonSchema ? { jsonSchema: prompt.jsonSchema } : {}),
          signal: this.signal,
          timeoutMs: UTILITY_TIMEOUT_MS,
        });
        const usage = await this.account(step, agent, answer.usage, false);
        const value = accept(answer.text);
        if (value === null) continue;
        return {
          value,
          result: {
            step,
            owner: 'system',
            text: answer.text,
            model: answer.model,
            requestedModel: budget.model,
            demo: provider.demo,
            startedAt: startedAt.toISOString(),
            durationMs: Date.now() - began,
            finish: answer.finish,
            usage,
            sources: [],
            searchQueries: [],
            notices: [],
          },
        };
      } catch (error) {
        if (!isProviderError(error)) throw error;
        if (error.usage.length > 0) await this.account(step, agent, error.usage, error.estimated);
        // Waiting for a second slow helper would cost more than its result is worth.
        if (error.safe.code === 'STOPPED' || error.safe.code === 'TIMEOUT') return null;
      }
    }
    return null;
  }

  private ruleBased(step: 'brief' | 'context', text: string, notice: string): StepResult {
    return {
      step,
      owner: 'system',
      text,
      model: '',
      requestedModel: '',
      demo: this.deps.config.demo,
      startedAt: this.now().toISOString(),
      durationMs: 0,
      finish: 'complete',
      usage: { ...addUsage([]), costUsd: 0, priced: true, estimated: false },
      sources: [],
      searchQueries: [],
      notices: [notice],
    };
  }

  private async writeBrief(): Promise<boolean> {
    const written = await this.askUtility(
      'brief',
      { system: BRIEF_SYSTEM, text: `${this.shared()}\n\n${BRIEF_INSTRUCTION}`, jsonSchema: BRIEF_SCHEMA },
      parseBrief,
    );
    if (this.signal.aborted) return this.fail('brief', providerSafeError('claude', 'STOPPED'));
    if (written) {
      this.complete({ ...written.result, text: '', brief: written.value });
    } else {
      const { command } = this.draft.route;
      this.complete({
        ...this.ruleBased('brief', '', 'Model koordinator tidak menjawab, jadi tugas dibaca dengan aturan sederhana.'),
        brief: heuristicBrief(command),
      });
    }
    await this.publishUsage();
    return true;
  }

  private async summariseHistory(): Promise<boolean> {
    const { older } = this.draft.history;
    const previous = this.request.context.summary;
    const written = await this.askUtility(
      'context',
      { system: SUMMARY_SYSTEM, text: summaryInstruction(previous?.text ?? '', older) },
      (text) => text.trim() || null,
    );
    if (this.signal.aborted) return this.fail('context', providerSafeError('claude', 'STOPPED'));
    if (written) {
      this.context = this.renderBackground(written.value);
      this.emit({
        type: 'context.updated',
        summary: {
          text: written.value,
          coveredTurnIds: [...(previous?.coveredTurnIds ?? []), ...older.map((turn) => turn.id)],
          updatedAt: this.now().toISOString(),
        },
      });
      this.complete(written.result);
    } else {
      // Not saved as the summary: the next run gets another chance to write a proper one.
      this.context = this.renderBackground(foldedExcerpt(previous?.text ?? '', older));
      this.complete(this.ruleBased('context', '', 'Ringkasan percakapan gagal ditulis; potongan percakapan lama dipakai sebagai gantinya.'));
    }
    await this.publishUsage();
    return true;
  }
}

