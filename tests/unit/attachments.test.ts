import { describe, expect, it } from 'vitest';
import { addFiles, readFile } from '@/lib/client/attachments';
import type { DraftFile } from '@/types/chat';

const LIMITS = { attachments: 4, attachmentBytes: 3_000_000 };
const file = (name: string, content: BlobPart, type = '') => new File([content], name, { type });

describe('readFile', () => {
  it('accepts text by its type or its name', async () => {
    expect(await readFile(file('data.csv', 'suhu,24', 'text/csv'))).toMatchObject({ kind: 'text', name: 'data.csv', mime: 'text/csv', size: 7 });
    expect(await readFile(file('mesin.log', 'ok'))).toMatchObject({ kind: 'text', mime: 'text/plain' });
  });

  it('reads the encoding Excel uses for CSV on Windows', async () => {
    const read = await readFile(file('ukur.csv', new Uint8Array([0x32, 0x34, 0xb0, 0x43]), 'application/vnd.ms-excel'));
    expect(await read.blob.text()).toBe('24°C');
  });

  it('accepts a real PDF and refuses a fake one', async () => {
    expect(await readFile(file('sop.pdf', '%PDF-1.7 isi', 'application/pdf'))).toMatchObject({ kind: 'pdf', mime: 'application/pdf' });
    await expect(readFile(file('sop.pdf', 'bukan', 'application/pdf'))).rejects.toThrow('“sop.pdf” bukan PDF yang sah.');
  });

  it('says what to do with files the agents cannot read', async () => {
    await expect(readFile(file('data.xlsx', 'PK'))).rejects.toThrow('“data.xlsx” belum didukung. Simpan dulu sebagai CSV atau PDF.');
    await expect(readFile(file('laporan.docx', 'PK'))).rejects.toThrow('Simpan dulu sebagai PDF atau teks.');
    await expect(readFile(file('film.mp4', 'x', 'video/mp4'))).rejects.toThrow('Pakai gambar, PDF, atau file teks.');
    await expect(readFile(file('biner.txt', new Uint8Array([0x61, 0x00, 0x62]), 'text/plain'))).rejects.toThrow('“biner.txt” bukan file teks.');
    await expect(readFile(file('kosong.txt', '', 'text/plain'))).rejects.toThrow('“kosong.txt” kosong.');
    await expect(readFile(file('besar.txt', 'a'.repeat(200_001), 'text/plain'))).rejects.toThrow('maksimal 200.000 karakter');
  });
});

describe('addFiles', () => {
  const draft = (id: string, size: number): DraftFile => ({ id, kind: 'pdf', name: `${id}.pdf`, mime: 'application/pdf', size, blob: new Blob() });

  it('keeps what fits and explains what does not', () => {
    const present = [draft('a', 1_000_000)];
    const { files, problems } = addFiles(present, [draft('b', 1_500_000), draft('c', 1_000_000), draft('d', 200_000)], LIMITS);
    expect(files.map((item) => item.id)).toEqual(['a', 'b', 'd']);
    expect(problems).toEqual(['“c.pdf” tidak ditambahkan: total lampiran maksimal 3 MB.']);
  });

  it('stops at the number of files', () => {
    const { files, problems } = addFiles([], ['a', 'b', 'c', 'd', 'e'].map((id) => draft(id, 10)), LIMITS);
    expect(files).toHaveLength(4);
    expect(problems).toEqual(['“e.pdf” tidak ditambahkan: maksimal 4 file per perintah.']);
  });
});
