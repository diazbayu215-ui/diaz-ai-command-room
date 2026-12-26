import { describe, expect, it } from 'vitest';
import { looksLikeResearch, readMention, resolveRoute } from '@/lib/orchestrator/router';

const ui = { mode: 'team', agent: 'auto' } as const;
const both = { claude: true, gemini: true };

describe('mentions', () => {
  it.each([
    ['@claude buat rencana', 'single', 'claude', 'buat rencana'],
    ['@gemini cek angka ini', 'single', 'gemini', 'cek angka ini'],
    ['@team analisis proses painting', 'team', 'auto', 'analisis proses painting'],
    ['@deep analisis proses painting', 'deep', 'auto', 'analisis proses painting'],
    ['@DEEP analisis', 'deep', 'auto', 'analisis'],
    ['tolong cek ini @gemini', 'single', 'gemini', 'tolong cek ini'],
    ['@claude @gemini bandingkan', 'team', 'auto', 'bandingkan'],
    ['@claude, buat rencana', 'single', 'claude', 'buat rencana'],
  ])('%s', (text, mode, agent, command) => {
    expect(readMention(text)).toEqual({ route: { mode, agent }, command });
  });

  it('keeps a mention in the middle of a sentence readable', () => {
    expect(readMention('bandingkan jawaban @claude dengan data ini')).toEqual({
      route: { mode: 'single', agent: 'claude' },
      command: 'bandingkan jawaban @claude dengan data ini',
    });
  });

  it.each(['tulis ke budi@claude.com', 'buka https://x.com/@gemini_id', 'pakai @teamwork', 'lihat @claude.ai'])(
    'is not triggered by addresses and longer names: %s',
    (text) => expect(readMention(text)).toEqual({ route: null, command: text }),
  );
});

describe('resolveRoute', () => {
  it('lets a mention win over the mode chosen in the UI', () => {
    expect(resolveRoute({ text: '@gemini cek', ...ui, available: both })).toMatchObject({ mode: 'single', agent: 'gemini' });
  });

  it('uses the mode of the UI without a mention', () => {
    expect(resolveRoute({ text: 'analisis', ...ui, available: both })).toMatchObject({ mode: 'team', agent: 'auto' });
  });

  it('sends quick questions about current facts to Gemini and the rest to Claude', () => {
    const quick = { mode: 'quick', agent: 'auto', available: both } as const;
    expect(resolveRoute({ text: 'berapa harga nikel hari ini?', ...quick })).toMatchObject({ mode: 'quick', agent: 'gemini' });
    expect(resolveRoute({ text: 'perbaiki kalimat ini', ...quick })).toMatchObject({ mode: 'quick', agent: 'claude' });
    expect(resolveRoute({ text: 'perbaiki kalimat ini', ...quick }).reason).toBeTruthy();
  });

  it('routes a quick question to the only agent that is configured', () => {
    const route = resolveRoute({ text: 'berita terbaru', mode: 'quick', agent: 'auto', available: { claude: true, gemini: false } });
    expect(route.agent).toBe('claude');
  });

  it('respects an agent picked by hand, even for current facts', () => {
    expect(resolveRoute({ text: 'berita terbaru', mode: 'quick', agent: 'claude', available: both }).agent).toBe('claude');
  });

  it('needs a concrete agent in SINGLE mode and falls back to Claude', () => {
    expect(resolveRoute({ text: 'halo', mode: 'single', agent: 'auto', available: both }).agent).toBe('claude');
  });
});

describe('looksLikeResearch', () => {
  it.each(['harga emas terbaru', 'What is the latest Next.js version?', 'carikan referensi jurnal', 'regulasi K3 2026'])('%s: yes', (text) =>
    expect(looksLikeResearch(text, 2026)).toBe(true),
  );
  it.each(['buat fungsi sorting', 'ringkas teks ini', 'hitung OEE dari 80%, 90%, 95%'])('%s: no', (text) =>
    expect(looksLikeResearch(text, 2026)).toBe(false),
  );
});
