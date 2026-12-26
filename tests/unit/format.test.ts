import { describe, expect, it } from 'vitest';
import { formatDay, formatWhen } from '@/lib/format';

const at = (hours: number, day = 26) => new Date(2026, 11, day, hours, 5).toISOString();

describe('formatWhen', () => {
  it('is short for today and names the day for anything older', () => {
    const now = new Date(2026, 11, 26, 20, 0);
    expect(formatWhen(at(14), now)).toBe('14.05');
    expect(formatWhen(at(14, 25), now)).toBe('Kemarin 14.05');
    expect(formatWhen(at(14, 3), now)).toBe('3 Des 14.05');
    expect(formatWhen(new Date(2025, 11, 3, 14, 5).toISOString(), now)).toBe('3 Des 2025');
  });
});

describe('formatDay', () => {
  it('reads a calendar day without shifting it by the time zone', () => {
    expect(formatDay('2026-12-01')).toBe('1 Des');
  });
});
