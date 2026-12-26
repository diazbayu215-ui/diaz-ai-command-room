import { describe, expect, it } from 'vitest';
import { DISSENT_MARKER, DissentSplitter } from '@/lib/orchestrator/synthesis';

const item = { topic: 'Tekanan udara', claude: '2,5 bar', gemini: '3 bar', consequence: 'Uji coba dulu' };

function feed(chunks: string[]) {
  const splitter = new DissentSplitter();
  const streamed = chunks.map((chunk) => splitter.push(chunk)).join('');
  const { rest, dissent, parsed } = splitter.finish();
  return { visible: streamed + rest, dissent, parsed };
}

describe('DissentSplitter', () => {
  const full = `Jawaban akhir.\n\n${DISSENT_MARKER}\n${JSON.stringify([item])}`;

  it('separates the visible answer from the machine-readable disagreements', () => {
    const result = feed([full]);
    expect(result.visible.trim()).toBe('Jawaban akhir.');
    expect(result.dissent).toEqual([item]);
  });

  it('gives the same result however the text is cut into chunks', () => {
    for (const size of [1, 2, 3, 7, 16, 25]) {
      const chunks = full.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? [];
      const result = feed(chunks);
      expect(result.visible.trim(), `size ${size}`).toBe('Jawaban akhir.');
      expect(result.dissent, `size ${size}`).toEqual([item]);
    }
  });

  it('streams ordinary text at once and holds back only what could become the marker', () => {
    const splitter = new DissentSplitter();
    expect(splitter.push('Halo Diaz')).toBe('Halo Diaz');
    expect(splitter.push(' a << b')).toBe(' a << b');
    expect(splitter.push(' <<<PER')).toBe(' ');
    expect(splitter.push('SEN>>>')).toBe('<<<PERSEN>>>');
  });

  it('accepts JSON inside a code fence and an empty list', () => {
    expect(feed([`x\n${DISSENT_MARKER}\n\`\`\`json\n[]\n\`\`\``])).toMatchObject({ dissent: [], parsed: true });
  });

  it('shows the text of a list it cannot read instead of hiding it', () => {
    const result = feed([`Jawaban.\n${DISSENT_MARKER}\nClaude dan Gemini berbeda soal tekanan.`]);
    expect(result.visible).toContain('Claude dan Gemini berbeda soal tekanan.');
    expect(result.visible).not.toContain(DISSENT_MARKER);
    expect(result).toMatchObject({ dissent: [], parsed: false });
  });

  it('reports a missing marker', () => {
    expect(feed(['Jawaban tanpa penanda.'])).toMatchObject({ visible: 'Jawaban tanpa penanda.', dissent: [], parsed: false });
  });

  it('drops incomplete entries', () => {
    expect(feed([`x\n${DISSENT_MARKER}\n${JSON.stringify([item, { topic: '' }, 'teks'])}`]).dissent).toEqual([item]);
  });
});
