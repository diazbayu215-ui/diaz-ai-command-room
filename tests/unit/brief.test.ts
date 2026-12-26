import { describe, expect, it } from 'vitest';
import { BRIEF_SCHEMA, heuristicBrief, parseBrief } from '@/lib/orchestrator/brief';
import { detectSensitiveActions } from '@/lib/security/sensitive-actions';

const answer = {
  goal: 'Menurunkan cacat orange peel',
  context: ['Lini painting plastik'],
  constraints: ['Tanpa mesin baru'],
  expected_output: 'Rencana perbaikan bertahap',
  complexity: 'kompleks',
  work_items: ['Petakan penyebab', 'Susun uji coba'],
  claude_specialist: 'Manufacturing Consultant',
  gemini_specialist: 'Process Quality Analyst',
  needs_search: false,
  sensitive_actions: [],
};

describe('parseBrief', () => {
  it('reads the structured answer of the coordinator model', () => {
    expect(parseBrief(JSON.stringify(answer))).toEqual({
      goal: 'Menurunkan cacat orange peel',
      context: ['Lini painting plastik'],
      constraints: ['Tanpa mesin baru'],
      expectedOutput: 'Rencana perbaikan bertahap',
      complexity: 'kompleks',
      workItems: ['Petakan penyebab', 'Susun uji coba'],
      claudeSpecialist: 'Manufacturing Consultant',
      geminiSpecialist: 'Process Quality Analyst',
      needsSearch: false,
      sensitiveActions: [],
      origin: 'model',
    });
  });

  it('accepts JSON wrapped in a code fence', () => {
    expect(parseBrief(`\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``)?.goal).toBe('Menurunkan cacat orange peel');
  });

  it.each(['bukan json', '{}', JSON.stringify({ ...answer, goal: '' }), JSON.stringify({ ...answer, complexity: 'luar biasa' })])(
    'rejects an unusable answer: %s',
    (text) => expect(parseBrief(text)).toBeNull(),
  );

  it('cuts runaway lists and texts, because both agents pay for every word', () => {
    const brief = parseBrief(JSON.stringify({ ...answer, goal: 'x'.repeat(5_000), work_items: Array(50).fill('kerja') }));
    expect(brief!.goal.length).toBeLessThanOrEqual(600);
    expect(brief!.workItems.length).toBeLessThanOrEqual(8);
  });

  it('asks for exactly the fields it reads', () => {
    expect([...BRIEF_SCHEMA.required].sort()).toEqual(Object.keys(answer).sort());
    expect(BRIEF_SCHEMA.additionalProperties).toBe(false);
  });
});

describe('heuristicBrief', () => {
  it('still gives both agents a usable task when no model could write one', () => {
    const brief = heuristicBrief('Cari harga resin terbaru lalu kirim email ke pemasok.');
    expect(brief).toMatchObject({ origin: 'heuristic', needsSearch: true });
    expect(brief.goal).toContain('Cari harga resin terbaru');
    expect(brief.sensitiveActions).toEqual(['Mengirim email']);
  });
});

describe('detectSensitiveActions', () => {
  it.each([
    ['kirim email penawaran ke PT Maju', 'Mengirim email'],
    ['Emailkan laporan ini ke bos', 'Mengirim email'],
    ['tolong belikan 3 kaleng cat', 'Membeli barang'],
    ['transfer 5 juta ke rekening vendor', 'Transaksi keuangan'],
    ['jual semua BTC saya sekarang', 'Trading crypto'],
    ['hapus semua file di folder produksi', 'Menghapus file'],
    ['posting artikel ini ke LinkedIn', 'Mempublikasikan konten'],
    ['deploy ke production malam ini', 'Mengubah sistem produksi'],
  ])('%s → %s', (command, action) => expect(detectSensitiveActions(command)).toContain(action));

  it.each([
    'Analisis bagaimana cara meningkatkan efisiensi proses painting dan mengurangi defect orange peel.',
    'jelaskan cara kerja email SMTP',
    'apa itu trading crypto?',
    'hitung biaya produksi per unit',
    'buat ringkasan artikel ini',
    'strategi transfer pengetahuan antar tim',
  ])('leaves an ordinary command alone: %s', (command) => expect(detectSensitiveActions(command)).toEqual([]));
});
