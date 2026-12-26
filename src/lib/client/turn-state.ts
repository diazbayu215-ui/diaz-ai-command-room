import { MEMBERS } from '@/config/members';
import type { AgentChoice, RunMode } from '@/types/agents';
import type { StepView, TurnRun, TurnStatus } from '@/types/chat';
import type { SafeError, SequencedEvent, StepId, StepResult } from '@/types/run';

/** Pure functions that turn server events into what the chat shows. Nothing here invents activity. */

export function newRun(runId: string, mode: RunMode, agent: AgentChoice): TurnRun {
  return {
    runId,
    lastSeq: 0,
    status: 'running',
    mode,
    agent,
    plan: [],
    demo: false,
    steps: {},
    missing: [],
    earlierUsd: 0,
    costUsd: 0,
    yielded: false,
  };
}

/** A retry or continuation: finished steps stay, everything else is done again. */
export function beginAttempt(run: TurnRun, runId: string): TurnRun {
  const kept = Object.entries(run.steps).filter(([, view]) => view.status === 'done');
  return { ...newRun(runId, run.mode, run.agent), plan: run.plan, demo: run.demo, steps: Object.fromEntries(kept), earlierUsd: run.costUsd, costUsd: run.costUsd };
}

function withStep(run: TurnRun, step: StepId, change: (view: StepView) => StepView): TurnRun {
  const view = run.steps[step];
  return view ? { ...run, steps: { ...run.steps, [step]: change(view) } } : run;
}

export function reduceRun(run: TurnRun, event: SequencedEvent): TurnRun {
  if (event.seq <= run.lastSeq) return run;
  return apply({ ...run, lastSeq: event.seq }, event);
}

function apply(run: TurnRun, event: SequencedEvent): TurnRun {
  switch (event.type) {
    case 'run.started':
      return {
        ...run,
        status: 'running',
        mode: event.mode,
        agent: event.agent,
        plan: event.plan,
        demo: event.demo,
        ...(event.routingReason ? { routingReason: event.routingReason } : {}),
      };
    case 'step.started': {
      const view: StepView = { step: event.step, owner: event.owner, status: 'running', model: event.model, startedAt: event.at, text: '' };
      return { ...run, steps: { ...run.steps, [event.step]: view } };
    }
    case 'step.activity':
      return withStep(run, event.step, (view) => ({ ...view, phase: event.phase, detail: event.detail }));
    case 'step.delta':
      return withStep(run, event.step, (view) => ({ ...view, text: view.text + event.text }));
    case 'step.completed': {
      const { result } = event;
      const view: StepView = {
        step: event.step,
        owner: result.owner,
        status: 'done',
        model: result.model,
        startedAt: result.startedAt,
        endedAt: new Date(Date.parse(result.startedAt) + result.durationMs).toISOString(),
        text: '',
        result,
      };
      return { ...run, steps: { ...run.steps, [event.step]: view } };
    }
    case 'step.failed':
      return withStep(run, event.step, (view) => ({ ...view, status: 'failed', error: event.error, endedAt: event.at }));
    case 'run.yielded':
      return { ...run, yielded: true, costUsd: run.earlierUsd + event.costUsd };
    case 'run.finished':
      return {
        ...run,
        status: event.outcome,
        collaboration: event.collaboration,
        missing: event.missing,
        costUsd: run.earlierUsd + event.costUsd,
        finishedAt: event.at,
        ...(event.error ? { error: event.error } : {}),
      };
    case 'context.updated':
    case 'usage':
      // These concern the conversation and the budget, not this one command.
      return run;
  }
}

/** Closes a run that ended without a last word from the server. */
export function endRun(run: TurnRun, status: TurnStatus, error: SafeError | undefined, at: string): TurnRun {
  const steps = Object.fromEntries(
    Object.entries(run.steps).map(([step, view]) => [step, view.status === 'running' ? { ...view, status: 'failed', error, endedAt: at } : view]),
  ) as TurnRun['steps'];
  return { ...run, status, steps, finishedAt: at, ...(error ? { error } : {}) };
}

/** Finished work that a new attempt does not have to repeat. */
export function finishedResults(run: TurnRun): StepResult[] {
  return Object.values(run.steps).flatMap((view) => (view.status === 'done' && view.result ? [view.result] : []));
}

/** What the next command should know about this one. */
export function answerOf(run: TurnRun): string {
  const text = (step: StepId) => run.steps[step]?.result?.text ?? '';
  const complete = text('claude.final') || text('claude.answer') || text('gemini.answer');
  if (complete) return complete;
  return (['claude', 'gemini'] as const)
    .filter((agent) => text(`${agent}.analysis`))
    .map((agent) => `${MEMBERS[agent].name}: ${text(`${agent}.analysis`)}`)
    .join('\n\n');
}
