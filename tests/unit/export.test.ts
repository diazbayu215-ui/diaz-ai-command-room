import { describe, expect, it } from 'vitest';
import { newRun } from '@/lib/client/turn-state';
import { exportThread } from '@/lib/storage/export';
import type { StepView, Thread, Turn } from '@/types/chat';
import type { StepId, StepResult } from '@/types/run';

const AT = '2026-12-26T03:00:00.000Z';
const thread: Thread = { id: 'a', title: 'Orange peel / lini 2', createdAt: AT, updatedAt: AT, notes: ['Pabrik Bekasi'] };

const view = (step: StepId, values: Partial<StepResult>): StepView => ({
  step,
  owner: step.startsWith('claude') ? 'claude' : 'gemini',
  status: 'done',
  model: 'model-x',
  startedAt: AT,
  text: '',
  result: {
    step,
    owner: step.startsWith('claude') ? 'claude' : 'gemini',
    text: '',
    model: 'model-x',
    requestedModel: 'model-x',
    demo: false,
    startedAt: AT,
    durationMs: 1,
    finish: 'complete',
    usage: { input: 0, cachedInput: 0, cacheWrite: 0, output: 0, reasoning: 0, searches: 0, costUsd: 0, priced: true, estimated: false },
    sources: [],
    searchQueries: [],
    notices: [],
    ...values,
  },
});

const turn: Turn = {
  id: 't1',
  threadId: 'a',
  createdAt: AT,
  command: 'Kurangi orange peel',
  mode: 'team',
  agent: 'auto',
  files: [{ id: 'f', kind: 'image', name: 'panel.jpg', mime: 'image/jpeg', size: 10 }],
  run: {
    ...newRun('run-1', 'team', 'auto'),
    status: 'completed',
    steps: {
      'claude.analysis': view('claude.analysis', { text: 'Analisis C' }),
      'gemini.analysis': view('gemini.analysis', { text: 'Analisis G', sources: [{ title: 'Jurnal Cat', url: 'https://example.com/cat' }] }),
      'claude.final': view('claude.final', {
        text: 'Jawaban akhir',
        dissent: [{ topic: 'Tekanan', claude: '2,5 bar', gemini: '3 bar', consequence: 'Uji dulu' }],
      }),
    },
  },
};

describe('exportThread', () => {
  it('writes a readable Markdown file with every author, source and disagreement', () => {
    const { name, content, mime } = exportThread(thread, [turn], 'markdown', new Date(AT));
    expect(name).toBe('orange-peel-lini-2.md');
    expect(mime).toContain('text/markdown');
    for (const part of ['# Orange peel / lini 2', 'Kurangi orange peel', 'panel.jpg', 'Claude, Chief Architect', 'Analisis C', 'Gemini, Independent Analyst', 'Analisis G', '[Jurnal Cat](https://example.com/cat)', 'Jawaban akhir', 'Tekanan', '2,5 bar', 'Uji dulu', 'Pabrik Bekasi']) {
      expect(content).toContain(part);
    }
    expect(content.indexOf('Analisis C')).toBeLessThan(content.indexOf('Jawaban akhir'));
  });

  it('marks demo text as such', () => {
    const demo = { ...turn, run: { ...turn.run, demo: true } };
    expect(exportThread(thread, [demo], 'markdown', new Date(AT)).content).toContain('DEMO');
  });

  it('writes JSON that can be read back', () => {
    const { name, content } = exportThread(thread, [turn], 'json', new Date(AT));
    expect(name).toBe('orange-peel-lini-2.json');
    expect(JSON.parse(content)).toMatchObject({ format: 'diaz-room', version: 1, exportedAt: AT, thread, turns: [{ command: 'Kurangi orange peel' }] });
  });
});
