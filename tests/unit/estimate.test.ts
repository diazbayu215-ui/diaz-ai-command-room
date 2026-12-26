import { describe, expect, it } from 'vitest';
import { readServerConfig } from '@/config/env';
import { planSteps } from '@/lib/orchestrator/plan';
import { attachmentTokens, estimateRun, estimateTokens } from '@/lib/usage/estimate';

const config = readServerConfig({});
const base = {
  models: config.models,
  maxOutputTokens: { claude: 10_000, gemini: 40_000 },
  sharedTokens: 0,
  prior: {},
  searchPossible: false,
};

describe('estimateRun', () => {
  it('is an upper bound: full output for every step, and every earlier output read again as input', () => {
    const estimate = estimateRun({ ...base, plan: planSteps('team', 'auto') }, config);
    const step = (id: string) => estimate.steps.find((item) => item.step === id)!.maxUsd;
    // Output alone: Claude 10k tokens * $20/M, Gemini 40k tokens * $7.5/M.
    expect(step('claude.analysis')).toBeGreaterThanOrEqual(0.2);
    expect(step('gemini.analysis')).toBeGreaterThanOrEqual(0.3);
    // The synthesis also reads 50k tokens of analyses, at least 50k * $4/M = $0.20 on top of $0.20.
    expect(step('claude.final')).toBeGreaterThanOrEqual(0.4);
    expect(estimate.maxUsd).toBeCloseTo(estimate.steps.reduce((sum, item) => sum + item.maxUsd, 0), 10);
  });

  it('costs more for DEEP than for TEAM', () => {
    const team = estimateRun({ ...base, plan: planSteps('team', 'auto') }, config);
    const deep = estimateRun({ ...base, plan: planSteps('deep', 'auto') }, config);
    expect(deep.maxUsd).toBeGreaterThan(team.maxUsd);
  });

  it('uses the cheap models for QUICK', () => {
    const quick = estimateRun({ ...base, plan: planSteps('quick', 'claude'), fast: true }, config);
    expect(quick.steps[0]?.model).toBe('claude-haiku-5-5');
    expect(quick.maxUsd).toBeLessThan(0.01);
  });

  it('leaves out steps that already succeeded and counts their real size as input', () => {
    const plan = planSteps('team', 'auto');
    const estimate = estimateRun(
      { ...base, plan, prior: { brief: 0, 'claude.analysis': 500, 'gemini.analysis': 500 } },
      config,
    );
    expect(estimate.steps.map((item) => item.step)).toEqual(['claude.final']);
    expect(estimate.maxUsd).toBeLessThan(0.25);
  });

  it('names models without a price instead of pretending they are free', () => {
    const estimate = estimateRun(
      { ...base, plan: planSteps('single', 'gemini'), models: { ...config.models, geminiMain: 'gemini-9-future' } },
      config,
    );
    expect(estimate.unpricedModels).toEqual(['gemini-9-future']);
  });

  it('includes room for searches when Gemini may search', () => {
    const plan = planSteps('single', 'gemini');
    const without = estimateRun({ ...base, plan }, config).maxUsd;
    const withSearch = estimateRun({ ...base, plan, searchPossible: true }, config).maxUsd;
    expect(withSearch).toBeGreaterThan(without);
  });
});

describe('estimateTokens', () => {
  it('stays above the usual ratio of real tokenizers for Indonesian text', () => {
    // 58 characters; real tokenizers need roughly 14-20 tokens for this sentence.
    expect(estimateTokens('Bagaimana cara mengurangi cacat kulit jeruk saat painting?')).toBeGreaterThanOrEqual(20);
    expect(estimateTokens('')).toBe(0);
  });
});

describe('attachmentTokens', () => {
  const pdf = (body: string) => Buffer.from(body, 'latin1').toString('base64');

  it('charges a PDF per page', () => {
    const page = '<< /Type /Page >>';
    const one = attachmentTokens({ kind: 'pdf', name: 'a.pdf', mime: 'application/pdf', data: pdf(page) });
    const three = attachmentTokens({ kind: 'pdf', name: 'a.pdf', mime: 'application/pdf', data: pdf(page.repeat(3)) });
    expect(three).toBe(one * 3);
  });

  it('does not mistake the page tree for a page', () => {
    const one = attachmentTokens({ kind: 'pdf', name: 'a.pdf', mime: 'application/pdf', data: pdf('<< /Type /Page >>') });
    const tree = attachmentTokens({ kind: 'pdf', name: 'a.pdf', mime: 'application/pdf', data: pdf('<< /Type /Pages >><< /Type /Page >>') });
    expect(tree).toBe(one);
  });

  it('assumes many pages when a compressed PDF hides its page count', () => {
    const hidden = attachmentTokens({ kind: 'pdf', name: 'a.pdf', mime: 'application/pdf', data: pdf('x'.repeat(400_000)) });
    const one = attachmentTokens({ kind: 'pdf', name: 'a.pdf', mime: 'application/pdf', data: pdf('<< /Type /Page >>') });
    expect(hidden).toBeGreaterThan(one * 4);
  });
});
