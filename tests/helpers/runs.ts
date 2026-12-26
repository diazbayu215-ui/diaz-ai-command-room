import { newRun, reduceRun } from '@/lib/client/turn-state';
import { ownerOf, planSteps } from '@/lib/orchestrator/plan';
import type { AgentChoice, RunMode } from '@/types/agents';
import type { Turn, TurnRun } from '@/types/chat';
import type { ActivityPhase, RunEvent, StepId, StepResult } from '@/types/run';

export const AT = '2026-12-26T03:00:00.000Z';

export const begin = (step: StepId): RunEvent => ({ type: 'step.started', step, owner: ownerOf(step), model: 'model-x', demo: false, at: AT });

export const act = (step: StepId, phase: ActivityPhase, detail?: string): RunEvent => ({ type: 'step.activity', step, phase, detail });

export const write = (step: StepId, text: string): RunEvent => ({ type: 'step.delta', step, text });

export const fail = (step: StepId, message = 'Gemini tidak selesai dalam 240 detik.'): RunEvent => ({
  type: 'step.failed',
  step,
  error: { code: 'TIMEOUT', message, retryable: true },
  at: AT,
});

/** What the server reports for a step that was running when Diaz pressed Stop. */
export const stop = (step: StepId): RunEvent => ({
  type: 'step.failed',
  step,
  error: { code: 'STOPPED', message: 'Dihentikan oleh Diaz.', retryable: true },
  at: AT,
});

export const done = (step: StepId, values: Partial<StepResult> = {}): RunEvent => ({
  type: 'step.completed',
  step,
  result: {
    step,
    owner: ownerOf(step),
    text: `Isi ${step}`,
    model: 'model-x',
    requestedModel: 'model-x',
    demo: false,
    startedAt: AT,
    durationMs: 4_000,
    finish: 'complete',
    usage: { input: 1_000, cachedInput: 0, cacheWrite: 0, output: 500, reasoning: 200, searches: 0, costUsd: 0.01, priced: true, estimated: false },
    sources: [],
    searchQueries: [],
    notices: [],
    ...values,
  },
});

export const finish = (values: Partial<Extract<RunEvent, { type: 'run.finished' }>> = {}): RunEvent => ({
  type: 'run.finished',
  outcome: 'completed',
  collaboration: 'both',
  missing: [],
  costUsd: 0.04,
  at: AT,
  ...values,
});

/** Plays events the way the server sends them. */
export function play(events: RunEvent[], mode: RunMode = 'team', options: { agent?: AgentChoice; demo?: boolean } = {}): TurnRun {
  const agent = options.agent ?? (mode === 'team' || mode === 'deep' ? 'auto' : 'claude');
  const started: RunEvent = {
    type: 'run.started',
    runId: 'run-1',
    mode,
    agent,
    plan: planSteps(mode, agent),
    demo: options.demo ?? false,
    estimate: { maxUsd: 1, unpricedModels: [], steps: [] },
    at: AT,
  };
  return [started, ...events].reduce((run, event, index) => reduceRun(run, { ...event, seq: index + 1 }), newRun('run-1', mode, agent));
}

export const turnOf = (run: TurnRun, values: Partial<Turn> = {}): Turn => ({
  id: 'turn-1',
  threadId: 'thread-1',
  createdAt: AT,
  command: 'Kurangi defect orange peel',
  mode: run.mode,
  agent: run.agent,
  files: [],
  run,
  ...values,
});
