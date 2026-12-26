import { describe, expect, it } from 'vitest';
import { closeOpenMarks, splitBlocks } from '@/components/chat/markdown-blocks';

describe('splitBlocks', () => {
  it('separates paragraphs, so only the last one is drawn again while text arrives', () => {
    expect(splitBlocks('# Judul\n\nSatu\nmasih satu\n\n\nDua')).toEqual(['# Judul', 'Satu\nmasih satu', 'Dua']);
    const before = splitBlocks('Satu\n\nDu');
    const after = splitBlocks('Satu\n\nDua\n\nTi');
    expect(after[0]).toBe(before[0]);
  });

  it('keeps code together, blank lines and lookalikes included', () => {
    const code = '```ts\nconst a = 1;\n\n~~~\n\nconst b = 2;\n```';
    expect(splitBlocks(`Lihat:\n\n${code}\n\nSelesai`)).toEqual(['Lihat:', code, 'Selesai']);
  });

  it('keeps code together that is still being written', () => {
    expect(splitBlocks('Lihat:\n\n````\na\n\n```\n\nb')).toEqual(['Lihat:', '````\na\n\n```\n\nb']);
  });

  it('keeps a numbered list together, or its numbers would start again at 1', () => {
    const list = '1. Ukur\n\n   Pakai ford cup.\n\n2. Catat\n\n- anak\n\n10) Ulangi';
    expect(splitBlocks(`${list}\n\nPenutup`)).toEqual([list, 'Penutup']);
  });

  it('keeps everything together when links are defined elsewhere in the text', () => {
    const text = 'Lihat [panduan][1].\n\nLain.\n\n[1]: https://example.com';
    expect(splitBlocks(text)).toEqual([text]);
  });

  it('has nothing to draw for an empty text', () => {
    expect(splitBlocks(' \n\n ')).toEqual([]);
  });
});

describe('closeOpenMarks', () => {
  it.each([
    ['bold', '- **Suhu bo', '- **Suhu bo**'],
    ['bold that was only just opened', 'Penyebab: **', 'Penyebab: '],
    ['bold with half of its closing mark', '**Suhu booth*', '**Suhu booth**'],
    ['bold that ends with a space for now', '**Suhu ', '**Suhu** '],
    ['italics', 'pantau *first pass', 'pantau *first pass*'],
    ['code', 'jalankan `npm ru', 'jalankan `npm ru`'],
    ['a link whose address is still arriving', 'Lihat [ISO 2808](https://www.iso', 'Lihat ISO 2808'],
  ])('finishes %s, so its marks never show while text arrives', (_name, text, drawn) => {
    expect(closeOpenMarks(text)).toBe(drawn);
  });

  it.each([
    ['finished text', '**Suhu** naik, *lalu* `turun`. Lihat [ISO](https://iso.org).'],
    ['a list that uses stars', '* Ukur suhu'],
    ['multiplication', 'Luas 3 * 4 meter'],
    ['stars inside code', 'pakai `a ** b` di sini'],
    ['code that is still being written', '```py\nx = a ** b'],
  ])('leaves %s alone', (_name, text) => {
    expect(closeOpenMarks(text)).toBe(text);
  });

  it('looks only at the last line; everything above is finished', () => {
    expect(closeOpenMarks('Harga *mulai\nLalu **Suhu')).toBe('Harga *mulai\nLalu **Suhu**');
  });
});
