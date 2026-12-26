import { describe, expect, it } from 'vitest';
import { costTicks } from '@/components/usage/cost-scale';

describe('costTicks', () => {
  it('uses round amounts that cover the highest day', () => {
    expect(costTicks(3.2)).toEqual([0, 1, 2, 3, 4]);
    expect(costTicks(0.9)).toEqual([0, 0.5, 1]);
    expect(costTicks(0.042)).toEqual([0, 0.02, 0.04, 0.06]);
    expect(costTicks(5)).toEqual([0, 2, 4, 6]);
    expect(costTicks(120)).toEqual([0, 50, 100, 150]);
  });

  it('has a scale even when nothing was spent', () => {
    expect(costTicks(0)).toEqual([0, 0.01]);
  });
});
