import { describe, expect, it } from 'vitest';
import { beginAttempt, endRun, newRun } from '@/lib/client/turn-state';
import { activityOf, lookOf, outcomeNotice, progressText, workingMs } from '@/lib/client/turn-view';
import type { StepView } from '@/types/chat';
import type { RunEvent, StepId } from '@/types/run';
import { act, AT, begin, done, fail, finish, play, stop } from '@tests/helpers/runs';

const view = (events: RunEvent[], step: StepId): StepView => play(events, 'deep').steps[step]!;

describe('activityOf', () => {
  it('claims nothing before the provider has answered', () => {
    expect(activityOf(view([begin('claude.analysis')], 'claude.analysis'))).toEqual({ label: 'Menunggu respons' });
  });

  it('tells thinking, searching, analysing and reviewing apart', () => {
    const steps: [RunEvent, string, string | undefined][] = [
      [act('gemini.analysis', 'thinking', 'Memeriksa angka'), 'Berpikir', 'Memeriksa angka'],
      [act('gemini.analysis', 'searching', 'standar ISO 12944'), 'Mencari di web', 'standar ISO 12944'],
      [act('gemini.analysis', 'writing'), 'Menganalisis', undefined],
    ];
    for (const [event, label, detail] of steps) {
      expect(activityOf(view([begin('gemini.analysis'), event], 'gemini.analysis'))).toEqual({ label, ...(detail ? { detail } : {}) });
    }
    const reviewing = view([begin('gemini.critique'), act('gemini.critique', 'thinking', 'Menguji asumsi')], 'gemini.critique');
    expect(activityOf(reviewing)).toEqual({ label: 'Mereview proposal Claude', detail: 'Menguji asumsi' });
  });

  it('ends with done or failed', () => {
    expect(activityOf(view([begin('claude.final'), done('claude.final')], 'claude.final'))).toEqual({ label: 'Selesai' });
    expect(activityOf(view([begin('claude.final'), fail('claude.final')], 'claude.final'))).toEqual({ label: 'Gagal' });
  });

  it('does not call it a failure when Diaz pressed Stop', () => {
    const stopped = view([begin('claude.final'), stop('claude.final')], 'claude.final');
    expect(activityOf(stopped)).toEqual({ label: 'Dihentikan' });
    expect(lookOf(stopped)).toBe('stopped');
    expect(lookOf(view([begin('claude.final'), fail('claude.final')], 'claude.final'))).toBe('failed');
  });
});

describe('progressText', () => {
  it('names who is doing what right now', () => {
    const both = play([done('brief'), begin('claude.analysis'), begin('gemini.analysis'), act('claude.analysis', 'thinking'), act('gemini.analysis', 'thinking')]);
    expect(progressText(both, 'live')).toBe('Claude dan Gemini: berpikir');
    const mixed = play([begin('claude.analysis'), begin('gemini.analysis'), act('claude.analysis', 'writing'), act('gemini.analysis', 'searching', 'x')]);
    expect(progressText(mixed, 'live')).toBe('Claude: menganalisis. Gemini: mencari di web');
    expect(progressText(play([begin('brief'), act('brief', 'writing')]), 'live')).toBe('Memahami tugas');
  });

  it('says honestly when it is not in touch with the server', () => {
    const run = play([begin('claude.analysis')]);
    expect(progressText(newRun('r', 'team', 'auto'), 'sending')).toBe('Mengirim perintah');
    expect(progressText(run, 'reconnecting')).toBe('Koneksi terputus, menyambung lagi');
    expect(progressText(run, 'stopping')).toBe('Menghentikan');
  });

  it('ends with the real outcome', () => {
    expect(progressText(play([finish({})]))).toBe('Selesai');
    expect(progressText(play([finish({ outcome: 'partial', missing: ['gemini'] })]))).toBe('Selesai sebagian');
    expect(progressText(play([finish({ outcome: 'stopped' })]))).toBe('Dihentikan');
  });
});

describe('outcomeNotice', () => {
  it('has nothing to add to a complete run', () => {
    expect(outcomeNotice(play([finish({})]))).toBeNull();
    expect(outcomeNotice(play([begin('brief')]))).toBeNull();
  });

  it('never presents one voice as teamwork', () => {
    const run = play([done('claude.analysis'), begin('gemini.analysis'), fail('gemini.analysis'), finish({ outcome: 'partial', collaboration: 'single', missing: ['gemini'] })]);
    expect(outcomeNotice(run)).toEqual({
      tone: 'warn',
      title: 'Gemini gagal, jadi tidak ada kolaborasi',
      text: 'Gemini tidak selesai dalam 240 detik. Yang tampil hanya hasil Claude, bukan jawaban gabungan.',
      action: 'Coba lagi Gemini',
    });
  });

  it('names the step that failed after both had delivered', () => {
    const run = play([done('claude.analysis'), done('gemini.analysis'), begin('claude.final'), fail('claude.final', 'Claude sedang sibuk.'), finish({ outcome: 'partial' })]);
    expect(outcomeNotice(run)).toEqual({
      tone: 'warn',
      title: 'Jawaban akhir gagal dibuat',
      text: 'Claude sedang sibuk. Langkah yang sudah selesai tetap tersimpan dan tidak dibayar dua kali.',
      action: 'Ulangi langkah ini',
    });
  });

  it('gives the reason when nobody answered', () => {
    const run = play([begin('claude.analysis'), begin('gemini.analysis'), fail('claude.analysis', 'Kunci Claude ditolak.'), fail('gemini.analysis', 'Kuota Gemini habis.'), finish({ outcome: 'failed', collaboration: 'none', missing: ['claude', 'gemini'] })]);
    expect(outcomeNotice(run)).toEqual({ tone: 'bad', title: 'Tidak ada jawaban', text: 'Kunci Claude ditolak. Kuota Gemini habis.', action: 'Coba lagi' });
  });

  it('gives the reason when the server refused the command', () => {
    const run = endRun(newRun('r', 'team', 'auto'), 'failed', { code: 'BUDGET_EXCEEDED', message: 'Batas harian tercapai.', retryable: false }, AT);
    expect(outcomeNotice(run)).toEqual({ tone: 'bad', title: 'Perintah tidak dijalankan', text: 'Batas harian tercapai.', action: 'Coba lagi' });
  });

  it('offers to continue what was stopped or lost', () => {
    expect(outcomeNotice(play([done('brief'), finish({ outcome: 'stopped', collaboration: 'none' })]))).toMatchObject({ tone: 'info', title: 'Dihentikan', action: 'Lanjutkan' });
    const lost = endRun(play([done('brief')]), 'interrupted', { code: 'RUN_NOT_FOUND', message: 'Server kehilangan proses ini.', retryable: true }, AT);
    expect(outcomeNotice(lost)).toEqual({ tone: 'warn', title: 'Proses terputus', text: 'Server kehilangan proses ini.', action: 'Lanjutkan' });
  });

  it('is gone while a new attempt is running', () => {
    const run = play([done('claude.analysis'), begin('gemini.analysis'), fail('gemini.analysis'), finish({ outcome: 'partial', missing: ['gemini'] })]);
    expect(outcomeNotice(beginAttempt(run, 'r2'))).toBeNull();
  });
});

describe('workingMs', () => {
  it('counts work done side by side only once', () => {
    const run = play([
      done('brief', { durationMs: 2_000 }),
      done('claude.analysis', { durationMs: 30_000 }),
      done('gemini.analysis', { durationMs: 45_000 }),
      done('claude.final', { durationMs: 20_000 }),
    ]);
    expect(workingMs(run)).toBe(67_000);
  });
});
