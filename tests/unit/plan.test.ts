import { describe, expect, it } from 'vitest';
import { inputsOf, planSteps, stagesOf } from '@/lib/orchestrator/plan';

describe('planSteps', () => {
  it('calls exactly one agent in QUICK and SINGLE', () => {
    expect(planSteps('quick', 'gemini')).toEqual(['gemini.answer']);
    expect(planSteps('single', 'claude')).toEqual(['claude.answer']);
  });

  it('lets both agents work and Claude merge in TEAM', () => {
    expect(planSteps('team', 'auto')).toEqual(['brief', 'claude.analysis', 'gemini.analysis', 'claude.final']);
  });

  it('adds exactly one peer-review cycle in DEEP', () => {
    expect(planSteps('deep', 'auto')).toEqual([
      'brief',
      'claude.analysis',
      'gemini.analysis',
      'gemini.critique',
      'claude.response',
      'claude.final',
    ]);
  });

  it('refuses a single-agent mode without a concrete agent', () => {
    expect(() => planSteps('single', 'auto')).toThrow();
  });
});

describe('stagesOf', () => {
  it('runs the two analyses at the same time and everything else in order', () => {
    expect(stagesOf(planSteps('deep', 'auto'))).toEqual([
      ['brief'],
      ['claude.analysis', 'gemini.analysis'],
      ['gemini.critique'],
      ['claude.response'],
      ['claude.final'],
    ]);
  });
});

describe('inputsOf', () => {
  it('gives the final synthesis every earlier contribution of its plan', () => {
    expect(inputsOf('claude.final', planSteps('team', 'auto'))).toEqual(['claude.analysis', 'gemini.analysis']);
    expect(inputsOf('claude.final', planSteps('deep', 'auto'))).toEqual([
      'claude.analysis',
      'gemini.analysis',
      'gemini.critique',
      'claude.response',
    ]);
  });

  it('keeps the two analyses independent of each other', () => {
    const plan = planSteps('team', 'auto');
    expect(inputsOf('claude.analysis', plan)).toEqual([]);
    expect(inputsOf('gemini.analysis', plan)).toEqual([]);
  });

  it('lets Gemini review the proposal and Claude answer the review', () => {
    const plan = planSteps('deep', 'auto');
    expect(inputsOf('gemini.critique', plan)).toEqual(['claude.analysis', 'gemini.analysis']);
    expect(inputsOf('claude.response', plan)).toEqual(['claude.analysis', 'gemini.critique']);
  });
});
