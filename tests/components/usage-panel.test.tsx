// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UsagePanel } from '@/components/usage/usage-panel';
import type { UsageEntry, UsageReport } from '@/types/api';
import { renderRoom } from '@tests/helpers/room';

const entry = (values: Partial<UsageEntry>): UsageEntry => ({
  id: 'e1',
  at: '2026-12-26T03:00:00.000Z',
  day: '2026-12-26',
  month: '2026-12',
  turnId: 't1',
  mode: 'team',
  step: 'claude.final',
  agent: 'claude',
  model: 'claude-opus-5-6',
  input: 2_400,
  cachedInput: 0,
  cacheWrite: 0,
  output: 700,
  reasoning: 250,
  searches: 0,
  costUsd: 0.0236,
  priced: true,
  estimated: false,
  ...values,
});

const report = (values: Partial<UsageReport['snapshot']> = {}): UsageReport => ({
  snapshot: { day: '2026-12-26', month: '2026-12', dayUsd: 4.1, monthUsd: 12, dayLimitUsd: 5, monthLimitUsd: 50, ratio: 0.82, level: 'warning', durable: true, ...values },
  byAgent: {
    claude: { costUsd: 9.5, calls: 42, input: 120_000, output: 80_000, searches: 0 },
    gemini: { costUsd: 2.5, calls: 30, input: 90_000, output: 40_000, searches: 6 },
  },
  byDay: Array.from({ length: 14 }, (_, index) => ({ day: `2026-12-${13 + index}`, claudeUsd: index === 13 ? 3.1 : 0.2, geminiUsd: index === 13 ? 1 : 0.1 })),
  recent: [entry({}), entry({ id: 'e2', agent: 'gemini', step: 'gemini.analysis', model: 'gemini-helium', costUsd: 0.01, estimated: true })],
  averages: { team: { costUsd: 0.06, runs: 12 } },
});

const show = (values?: UsageReport) => renderRoom(<UsagePanel />, { api: { readUsage: vi.fn(async () => values ?? report()) } });

describe('UsagePanel', () => {
  it('shows how much of both limits is used, and warns in words', async () => {
    await show();
    const day = await screen.findByRole('meter', { name: 'Hari ini' });
    expect(day.getAttribute('aria-valuenow')).toBe('82');
    expect(day.getAttribute('aria-valuetext')).toBe('US$4,10 dari US$5,00');
    expect(screen.getByRole('meter', { name: 'Bulan ini' }).getAttribute('aria-valuenow')).toBe('24');
    expect(screen.getByText('Mendekati batas')).toBeTruthy();
  });

  it('says so when a limit is reached', async () => {
    await show(report({ dayUsd: 5.2, ratio: 1.04, level: 'exceeded' }));
    expect(await screen.findByText('Batas tercapai')).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'Hari ini' }).getAttribute('aria-valuenow')).toBe('100');
  });

  it('splits the spending by agent', async () => {
    await show();
    const claude = await screen.findByRole('group', { name: 'Claude bulan ini' });
    expect(claude.textContent).toContain('US$9,50');
    expect(claude.textContent).toContain('42 panggilan');
    expect(screen.getByRole('group', { name: 'Gemini bulan ini' }).textContent).toContain('6 pencarian');
  });

  it('gives every value of the chart by pointer, by keyboard and as a table', async () => {
    const { user } = await show();
    const chart = await screen.findByRole('group', { name: /Biaya per hari/ });
    const reading = () => within(chart).getByRole('status').textContent;
    expect(reading()).toContain('26 Des');
    expect(reading()).toContain('US$4,10');
    const days = within(chart).getAllByRole('button', { name: /Des/ });
    expect(days).toHaveLength(14);
    await user.hover(days[0]!);
    expect(reading()).toContain('13 Des');
    expect(reading()).toContain('US$0,20');
    await user.unhover(days[0]!);
    expect(reading()).toContain('26 Des');
    days[13]!.focus();
    await user.keyboard('{ArrowLeft}');
    expect(reading()).toContain('25 Des');
    await user.click(screen.getByRole('button', { name: 'Lihat tabel' }));
    expect(within(screen.getByRole('table', { name: /Biaya per hari/ })).getAllByRole('row')).toHaveLength(15);
  });

  it('lists the latest calls and marks estimated amounts', async () => {
    await show();
    const table = await screen.findByRole('table', { name: 'Panggilan terakhir' });
    expect(table.textContent).toContain('Jawaban akhir');
    expect(table.textContent).toContain('US$0,0236');
    expect(within(table).getByText(/perkiraan/)).toBeTruthy();
  });

  it('gives the real average price of a mode', async () => {
    await show();
    expect((await screen.findByText(/12 perintah/)).textContent).toContain('US$0,06');
  });
});
