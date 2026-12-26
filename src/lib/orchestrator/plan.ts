import type { AgentChoice, AgentId, ModelSelection, ModelSlot, RunMode } from '@/types/agents';
import type { StepId, StepOwner } from '@/types/run';

/** Which earlier results a step reads. The two analyses read nothing, so they stay independent. */
const INPUTS: Readonly<Record<StepId, readonly StepId[]>> = {
  context: [],
  brief: [],
  'claude.answer': [],
  'gemini.answer': [],
  'claude.analysis': [],
  'gemini.analysis': [],
  'gemini.critique': ['claude.analysis', 'gemini.analysis'],
  'claude.response': ['claude.analysis', 'gemini.critique'],
  'claude.final': ['claude.analysis', 'gemini.analysis', 'gemini.critique', 'claude.response'],
};

/** The work a mode consists of. DEEP contains exactly one review cycle; agents never loop. */
export function planSteps(mode: RunMode, agent: AgentChoice): StepId[] {
  switch (mode) {
    case 'quick':
    case 'single':
      if (agent === 'auto') throw new Error(`Mode ${mode} needs a concrete agent`);
      return [`${agent}.answer`];
    case 'team':
      return ['brief', 'claude.analysis', 'gemini.analysis', 'claude.final'];
    case 'deep':
      return ['brief', 'claude.analysis', 'gemini.analysis', 'gemini.critique', 'claude.response', 'claude.final'];
  }
}

/** Groups a plan into stages; the steps of one stage run at the same time. */
export function stagesOf(plan: readonly StepId[]): StepId[][] {
  const stages: StepId[][] = [];
  for (const step of plan) {
    const previous = stages.at(-1);
    if (step === 'gemini.analysis' && previous?.[0] === 'claude.analysis') previous.push(step);
    else stages.push([step]);
  }
  return stages;
}

export function inputsOf(step: StepId, plan: readonly StepId[]): StepId[] {
  return INPUTS[step].filter((input) => plan.includes(input));
}

export function ownerOf(step: StepId): StepOwner {
  if (step.startsWith('claude.')) return 'claude';
  if (step.startsWith('gemini.')) return 'gemini';
  return 'system';
}

/** Briefs and summaries are written by a cheap model of whichever provider is available. */
export function isUtilityStep(step: StepId): boolean {
  return ownerOf(step) === 'system';
}

export const UTILITY_OUTPUT_TOKENS = 4_000;
export const QUICK_OUTPUT_TOKENS = 8_000;

export interface StepBudget {
  slot: ModelSlot;
  provider: AgentId;
  model: string;
  maxOutputTokens: number;
}

/** Decides which model does a step and how much it may write. */
export function budgetOf(
  step: StepId,
  options: { models: ModelSelection; maxOutputTokens: Record<AgentId, number>; fast: boolean; utilityAgent: AgentId },
): StepBudget {
  const owner = ownerOf(step);
  const provider = owner === 'system' ? options.utilityAgent : owner;
  const cheap = owner === 'system' || options.fast;
  const slot: ModelSlot = `${provider}${cheap ? 'Fast' : 'Main'}`;
  const limit = options.maxOutputTokens[provider];
  return {
    slot,
    provider,
    model: options.models[slot],
    maxOutputTokens:
      owner === 'system' ? UTILITY_OUTPUT_TOKENS : options.fast ? Math.min(limit, QUICK_OUTPUT_TOKENS) : limit,
  };
}
