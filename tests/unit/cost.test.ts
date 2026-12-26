import { describe, expect, it } from 'vitest';
import { readServerConfig } from '@/config/env';
import { addUsage, costOf, emptyUsage } from '@/lib/usage/cost';

const config = readServerConfig({});
const usage = (values: Partial<ReturnType<typeof emptyUsage>>) => ({ ...emptyUsage(), ...values });

describe('costOf', () => {
  it('bills each kind of Claude token at its own rate', () => {
    const cost = costOf(
      [{ model: 'claude-opus-5-6', ...usage({ input: 10_000, cachedInput: 50_000, cacheWrite: 8_000, output: 2_000 }) }],
      config,
    );
    // 10k*4 + 50k*0.2 + 8k*5 + 2k*20 per million = 0.04 + 0.01 + 0.04 + 0.04
    expect(cost.costUsd).toBeCloseTo(0.13, 10);
    expect(cost.priced).toBe(true);
  });

  it('does not bill reasoning twice, because it is already part of the output', () => {
    const cost = costOf([{ model: 'gemini-helium', ...usage({ output: 1_000_000, reasoning: 900_000 }) }], config);
    expect(cost.costUsd).toBeCloseTo(7.5, 10);
  });

  it('switches Haiku 5.5 to the long-prompt rate only above 100K prompt tokens, cache included', () => {
    const short = costOf([{ model: 'claude-haiku-5-5', ...usage({ input: 40_000, cachedInput: 60_000 }) }], config);
    const long = costOf([{ model: 'claude-haiku-5-5', ...usage({ input: 40_001, cachedInput: 60_000 }) }], config);
    expect(short.costUsd).toBeCloseTo(0.0046, 10); // 40k*0.10 + 60k*0.01
    expect(long.costUsd).toBeCloseTo(0.0230005, 10); // 40,001*0.50 + 60k*0.05
  });

  it('adds Google searches per thousand', () => {
    const cost = costOf([{ model: 'gemini-helium', ...usage({ searches: 3 }) }], config);
    expect(cost.costUsd).toBeCloseTo(0.042, 10);
  });

  it('prices every model of a fallback at its own rate', () => {
    const cost = costOf(
      [
        { model: 'claude-opus-5-6', ...usage({ input: 1_000_000 }) },
        { model: 'claude-opus-4-8', ...usage({ input: 1_000_000 }) },
      ],
      config,
    );
    expect(cost.costUsd).toBeCloseTo(9, 10); // 4 + 5
  });

  it('marks the cost as incomplete when a model has no configured price', () => {
    const cost = costOf([{ model: 'gemini-9-future', ...usage({ output: 5_000 }) }], config);
    expect(cost).toMatchObject({ costUsd: 0, priced: false });
  });

  it('is complete when an unpriced model used nothing', () => {
    expect(costOf([{ model: 'gemini-9-future', ...usage({}) }], config).priced).toBe(true);
  });
});

describe('addUsage', () => {
  it('sums token counts across attempts', () => {
    expect(addUsage([usage({ input: 5, output: 7, searches: 1 }), usage({ input: 3, reasoning: 2 })])).toEqual({
      input: 8,
      cachedInput: 0,
      cacheWrite: 0,
      output: 7,
      reasoning: 2,
      searches: 1,
    });
  });
});
