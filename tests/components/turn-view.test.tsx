// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TurnView } from '@/components/chat/turn-view';
import type { Turn } from '@/types/chat';
import { renderRoom } from '@tests/helpers/room';
import { act, begin, done, fail, finish, play, stop, turnOf, write } from '@tests/helpers/runs';

const show = (turn: Turn) => renderRoom(<TurnView turn={turn} following />, { turns: [turn] });
const message = (name: RegExp) => screen.getByRole('group', { name });

const team = [
  done('brief', { brief: { goal: 'Mengurangi orange peel', context: [], constraints: ['Tanpa mesin baru'], expectedOutput: 'Rencana', complexity: 'kompleks', workItems: ['Petakan penyebab'], claudeSpecialist: 'Manufacturing Consultant', geminiSpecialist: 'Quality Analyst', needsSearch: false, sensitiveActions: [], origin: 'model' } }),
  done('claude.analysis', { text: 'Viskositas terlalu tinggi.', model: 'claude-opus-5-6' }),
  done('gemini.analysis', { text: 'Suhu booth belum tercatat.', model: 'gemini-helium', sources: [{ title: 'ISO 12944', url: 'https://example.com/iso' }] }),
  done('claude.final', { text: 'Turunkan viskositas.', dissent: [{ topic: 'Tekanan udara', claude: '2,5 bar', gemini: '3 bar', consequence: 'Uji keduanya.' }] }),
];

describe('a finished TEAM command', () => {
  it('shows both agents as separate members and one final answer', async () => {
    await show(turnOf(play([...team, finish()])));
    expect(screen.getByText('Kurangi defect orange peel')).toBeTruthy();
    const claude = message(/^Claude, Chief Architect: Analisis strategis/);
    expect(within(claude).getByText('Viskositas terlalu tinggi.')).toBeTruthy();
    expect(claude.textContent).toContain('Claude Opus 5.6');
    const gemini = message(/^Gemini, Independent Analyst: Analisis independen/);
    expect(within(gemini).getByText('Suhu booth belum tercatat.')).toBeTruthy();
    expect(within(gemini).getByRole('link', { name: /ISO 12944/ }).getAttribute('href')).toBe('https://example.com/iso');
    const final = message(/^Jawaban akhir/);
    expect(within(final).getByText('Turunkan viskositas.')).toBeTruthy();
    expect(final.textContent).toContain('Disusun Claude dari analisis Claude dan Gemini');
  });

  it('lists open disagreements with both positions', async () => {
    await show(turnOf(play([...team, finish()])));
    const dissent = message(/^Perbedaan pendapat/);
    for (const text of ['Tekanan udara', '2,5 bar', '3 bar', 'Uji keduanya.']) expect(within(dissent).getByText(text)).toBeTruthy();
  });

  it('does not claim agreement when the list of disagreements could not be read', async () => {
    await show(turnOf(play([...team.slice(0, 3), done('claude.final'), finish()])));
    expect(screen.queryByText(/Tidak ada perbedaan pendapat/)).toBeNull();
    expect(screen.getByText(/Daftar perbedaan pendapat tidak terbaca/)).toBeTruthy();
  });

  it('shows how the task was understood on request', async () => {
    const { user } = await show(turnOf(play([...team, finish()])));
    expect(screen.queryByText('Mengurangi orange peel')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Pemahaman tugas/ }));
    expect(screen.getByText('Mengurangi orange peel')).toBeTruthy();
    expect(screen.getByText('Manufacturing Consultant')).toBeTruthy();
  });
});

describe('a command in progress', () => {
  it('shows what the backend reports, and no answer that does not exist yet', async () => {
    await show(turnOf(play([team[0]!, begin('claude.analysis'), begin('gemini.analysis'), act('claude.analysis', 'thinking', 'Memetakan penyebab'), act('gemini.analysis', 'writing'), write('gemini.analysis', 'Suhu bo')])));
    expect(message(/^Claude/).textContent).toContain('Berpikir');
    expect(message(/^Claude/).textContent).toContain('Memetakan penyebab');
    expect(within(message(/^Gemini/)).getByText('Suhu bo')).toBeTruthy();
    expect(screen.queryByRole('group', { name: /^Jawaban akhir/ })).toBeNull();
  });
});

describe('when an agent failed', () => {
  const partial = turnOf(play([...team.slice(0, 2), begin('gemini.analysis'), fail('gemini.analysis'), finish({ outcome: 'partial', collaboration: 'single', missing: ['gemini'] })]));

  it('says that there was no teamwork and offers to repeat only that agent', async () => {
    const { store, user } = await show(partial);
    const again = vi.spyOn(store, 'continueTurn').mockResolvedValue();
    expect(screen.getByText('Gemini gagal, jadi tidak ada kolaborasi')).toBeTruthy();
    expect(screen.queryByText(/Disusun Claude dari/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Coba lagi Gemini' }));
    expect(again).toHaveBeenCalledWith('turn-1');
  });
});

describe('when the final answer broke off', () => {
  it('shows what arrived, but not as the result', async () => {
    const events = [...team.slice(0, 3), begin('claude.final'), write('claude.final', 'Turunkan vis'), fail('claude.final', 'Sambungan ke Claude terputus.'), finish({ outcome: 'partial' })];
    await show(turnOf(play(events)));
    expect(screen.queryByRole('group', { name: 'Jawaban akhir' })).toBeNull();
    const partial = message(/^Jawaban akhir, belum selesai/);
    expect(within(partial).getByText('Turunkan vis')).toBeTruthy();
    expect(partial.textContent).not.toContain('Disusun Claude dari');
    expect(screen.getByText('Jawaban akhir gagal dibuat')).toBeTruthy();
  });

  it('shows no empty card when nothing arrived', async () => {
    await show(turnOf(play([...team.slice(0, 3), begin('claude.final'), fail('claude.final'), finish({ outcome: 'partial' })])));
    expect(screen.queryByRole('group', { name: /^Jawaban akhir,/ })).toBeNull();
  });
});

describe('when Diaz pressed Stop', () => {
  it('keeps what was written without calling it a failure', async () => {
    const events = [team[0]!, begin('claude.analysis'), begin('gemini.analysis'), write('claude.analysis', 'Viskositas ter'), stop('claude.analysis'), stop('gemini.analysis'), finish({ outcome: 'stopped', collaboration: 'none', missing: ['claude', 'gemini'] })];
    await show(turnOf(play(events)));
    const claude = message(/^Claude, Chief Architect/);
    expect(within(claude).getByText('Viskositas ter')).toBeTruthy();
    expect(claude.textContent).toContain('Dihentikan');
    expect(screen.queryByText(/Gagal/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Lanjutkan' })).toBeTruthy();
  });
});

describe('safety', () => {
  it('marks every text of the DEMO as an example', async () => {
    await show(turnOf(play([done('claude.answer', { demo: true, model: 'demo' }), finish({ collaboration: 'single' })], 'single', { agent: 'claude', demo: true })));
    expect(within(message(/^Claude/)).getByText('DEMO')).toBeTruthy();
  });

  it('shows the disagreements of the DEMO too, marked as an example', async () => {
    await show(turnOf(play([...team, finish()], 'team', { demo: true })));
    const dissent = message(/^Perbedaan pendapat/);
    expect(within(dissent).getByText('Tekanan udara')).toBeTruthy();
    expect(within(dissent).getByText('DEMO')).toBeTruthy();
  });

  it('names no model and claims no teamwork in the DEMO, while it writes and afterwards', async () => {
    const writing = [begin('claude.final'), write('claude.final', 'Contoh')].map((event) => ('model' in event ? { ...event, model: 'claude-opus-5-6' } : event));
    const steps = (['claude.analysis', 'gemini.analysis'] as const).map((step) => done(step, { demo: true, model: 'demo' }));
    for (const events of [[...steps, ...writing], [...steps, done('claude.final', { demo: true, model: 'demo' }), finish()]]) {
      const { unmount } = await show(turnOf(play(events, 'team', { demo: true })));
      expect(document.body.textContent).toContain('tidak ada AI yang dipanggil');
      expect(document.body.textContent).not.toMatch(/Disusun Claude|Opus|· demo/);
      unmount();
    }
  });

  it('never runs code or loads pictures from an answer', async () => {
    const text = '<img src=x onerror=alert(1)>\n\n[klik](javascript:alert(1))\n\n![diagram](https://evil.example/pixel.png?data=1)\n\n<script>alert(1)</script>';
    const { container } = await show(turnOf(play([done('claude.answer', { text }), finish({ collaboration: 'single' })], 'single')));
    expect(container.querySelector('img, script')).toBeNull();
    expect(container.querySelector('a[href^="javascript"]')).toBeNull();
    expect(screen.getByRole('link', { name: /diagram/ }).getAttribute('href')).toBe('https://evil.example/pixel.png?data=1');
  });

  it('reminds Diaz that real actions stay in human hands', async () => {
    await show(turnOf(play([done('claude.answer'), finish({ collaboration: 'single' })], 'single'), { command: '@claude kirim email ke supplier' }));
    expect(screen.getByText(/Mengirim email/).textContent).toContain('hanya menyusun draf');
  });

  it('shows the search suggestions Google requires in a sandbox without scripts', async () => {
    const { container } = await show(turnOf(play([done('gemini.answer', { searchSuggestions: '<a href="https://google.com/search?q=x">x</a>' }), finish({ collaboration: 'single' })], 'single', { agent: 'gemini' })));
    const frame = container.querySelector('iframe')!;
    expect(frame.getAttribute('sandbox')).toBe('allow-popups allow-popups-to-escape-sandbox');
    expect(frame.getAttribute('srcdoc')).toContain('https://google.com/search?q=x');
  });
});
