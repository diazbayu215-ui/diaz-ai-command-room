import { describe, expect, it } from 'vitest';
import { answerOf, beginAttempt, endRun, finishedResults, newRun, reduceRun } from '@/lib/client/turn-state';
import type { TurnRun } from '@/types/chat';
import type { RunEvent, StepId, StepResult } from '@/types/run';

const AT = '2026-12-26T03:00:00.000Z';

const result = (step: StepId, text: string, costUsd = 0.01): StepResult => ({
  step,
  owner: step.startsWith('claude') ? 'claude' : step.startsWith('gemini') ? 'gemini' : 'system',
  text,
  model: 'model-x',
  requestedModel: 'model-x',
  demo: false,
  startedAt: AT,
  durationMs: 4_000,
  finish: 'complete',
  usage: { input: 1, cachedInput: 0, cacheWrite: 0, output: 1, reasoning: 0, searches: 0, costUsd, priced: true, estimated: false },
  sources: [],
  searchQueries: [],
  notices: [],
});

const started: RunEvent = {
  type: 'run.started',
  runId: 'run-1',
  mode: 'team',
  agent: 'auto',
  plan: ['brief', 'claude.analysis', 'gemini.analysis', 'claude.final'],
  demo: false,
  estimate: { maxUsd: 1, unpricedModels: [], steps: [] },
  at: AT,
};
const begin = (step: StepId): RunEvent => ({ type: 'step.started', step, owner: 'claude', model: 'model-x', demo: false, at: AT });
const done = (step: StepId, text = 'isi'): RunEvent => ({ type: 'step.completed', step, result: result(step, text) });
const failed = (step: StepId): RunEvent => ({
  type: 'step.failed',
  step,
  error: { code: 'TIMEOUT', message: 'Gemini tidak selesai.', retryable: true },
  at: AT,
});
const finished = (values: Partial<Extract<RunEvent, { type: 'run.finished' }>> = {}): RunEvent => ({
  type: 'run.finished',
  outcome: 'completed',
  collaboration: 'both',
  missing: [],
  costUsd: 0.04,
  at: AT,
  ...values,
});

/** Plays events the way they arrive, numbered from 1. */
const play = (events: RunEvent[], from: TurnRun = newRun('run-1', 'team', 'auto')): TurnRun =>
  events.reduce((run, event, index) => reduceRun(run, { ...event, seq: from.lastSeq + index + 1 }), from);

describe('reduceRun', () => {
  it('shows an agent at work exactly as the server reports it', () => {
    let run = play([started, begin('claude.analysis')]);
    expect(run.steps['claude.analysis']).toMatchObject({ status: 'running', text: '' });
    expect(run.steps['claude.analysis']!.phase).toBeUndefined();
    run = play([{ type: 'step.activity', step: 'claude.analysis', phase: 'thinking', detail: 'Memetakan penyebab' }], run);
    expect(run.steps['claude.analysis']).toMatchObject({ phase: 'thinking', detail: 'Memetakan penyebab' });
    run = play(
      [
        { type: 'step.activity', step: 'claude.analysis', phase: 'writing' },
        { type: 'step.delta', step: 'claude.analysis', text: 'Vis' },
        { type: 'step.delta', step: 'claude.analysis', text: 'kositas' },
      ],
      run,
    );
    expect(run.steps['claude.analysis']).toMatchObject({ phase: 'writing', text: 'Viskositas' });
    expect(run.steps['claude.analysis']!.detail).toBeUndefined();
    expect(run.steps['gemini.analysis']).toBeUndefined();
  });

  it('ends with results, outcome and cost', () => {
    const run = play([started, begin('claude.final'), done('claude.final', 'Jawaban'), finished()]);
    expect(run).toMatchObject({ status: 'completed', collaboration: 'both', missing: [], costUsd: 0.04, finishedAt: AT });
    expect(run.steps['claude.final']).toMatchObject({ status: 'done', result: { text: 'Jawaban' } });
  });

  it('ignores events it has already seen, as after a reconnect', () => {
    const run = play([started, begin('claude.analysis'), { type: 'step.delta', step: 'claude.analysis', text: 'A' }]);
    const again = reduceRun(run, { type: 'step.delta', step: 'claude.analysis', text: 'A', seq: 3 });
    expect(again).toBe(run);
  });

  it('keeps what a failed agent had written, and leaves nothing running at the end', () => {
    const run = play([
      started,
      begin('gemini.analysis'),
      { type: 'step.delta', step: 'gemini.analysis', text: 'Setengah' },
      failed('gemini.analysis'),
      finished({ outcome: 'partial', collaboration: 'single', missing: ['gemini'] }),
    ]);
    expect(run.steps['gemini.analysis']).toMatchObject({ status: 'failed', text: 'Setengah', error: { code: 'TIMEOUT' } });
    expect(run).toMatchObject({ status: 'partial', missing: ['gemini'] });
  });
});

describe('endRun', () => {
  it('shows no agent as working once the connection to the run is gone', () => {
    const error = { code: 'RUN_NOT_FOUND', message: 'Hilang.', retryable: true } as const;
    const run = endRun(play([started, begin('brief'), done('brief'), begin('claude.analysis')]), 'interrupted', error, AT);
    expect(run).toMatchObject({ status: 'interrupted', error, finishedAt: AT });
    expect(run.steps['claude.analysis']).toMatchObject({ status: 'failed', error });
    expect(run.steps.brief).toMatchObject({ status: 'done' });
  });
});

describe('another attempt', () => {
  const partial = play([
    started,
    begin('brief'),
    done('brief'),
    begin('claude.analysis'),
    done('claude.analysis', 'Analisis A'),
    begin('gemini.analysis'),
    failed('gemini.analysis'),
    finished({ outcome: 'partial', collaboration: 'single', missing: ['gemini'], costUsd: 0.02 }),
  ]);

  it('keeps finished steps, drops failed ones, and adds up the cost', () => {
    expect(finishedResults(partial).map((item) => item.step)).toEqual(['brief', 'claude.analysis']);
    const next = beginAttempt(partial, 'run-2');
    expect(next).toMatchObject({ runId: 'run-2', lastSeq: 0, status: 'running', earlierUsd: 0.02, costUsd: 0.02, missing: [] });
    expect(next.steps['gemini.analysis']).toBeUndefined();
    const end = play([{ ...started, runId: 'run-2' }, begin('gemini.analysis'), done('gemini.analysis'), begin('claude.final'), done('claude.final'), finished()], next);
    expect(end.steps['claude.analysis']!.result!.text).toBe('Analisis A');
    expect(end).toMatchObject({ status: 'completed', costUsd: 0.06 });
  });

  it('is wanted when the server hands the rest of the work back', () => {
    const run = play([started, begin('claude.analysis'), done('claude.analysis'), { type: 'run.yielded', costUsd: 0.03, at: AT }]);
    expect(run).toMatchObject({ status: 'running', yielded: true, costUsd: 0.03 });
    expect(beginAttempt(run, 'run-2').yielded).toBe(false);
  });
});

describe('answerOf', () => {
  it('prefers the final answer', () => {
    expect(answerOf(play([started, done('claude.analysis', 'A'), done('claude.final', 'Akhir'), finished()]))).toBe('Akhir');
  });

  it('names the author when only parts exist', () => {
    const answer = answerOf(play([started, done('claude.analysis', 'A'), done('gemini.analysis', 'B'), finished({ outcome: 'partial' })]));
    expect(answer).toContain('Claude: A');
    expect(answer).toContain('Gemini: B');
  });

  it('is empty when nobody answered', () => {
    expect(answerOf(play([started, begin('claude.analysis'), failed('claude.analysis'), finished({ outcome: 'failed' })]))).toBe('');
  });
});
