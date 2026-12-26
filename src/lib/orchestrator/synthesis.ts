import { z } from 'zod';
import type { Dissent, StepId } from '@/types/run';
import { parseJson } from './brief';

/** Claude writes this line between the answer for Diaz and the machine-readable disagreements. */
export const DISSENT_MARKER = '<<<PERBEDAAN_PENDAPAT>>>';

const dissentSchema = z.object({
  topic: z.string().trim().min(1),
  claude: z.string().trim().min(1),
  gemini: z.string().trim().min(1),
  consequence: z.string().trim().catch(''),
});

/** Lets the answer stream to the screen while keeping the marker and the list behind it out of sight. */
export class DissentSplitter {
  private held = '';
  private tail: string | null = null;

  push(chunk: string): string {
    if (this.tail !== null) {
      this.tail += chunk;
      return '';
    }
    const text = this.held + chunk;
    const at = text.indexOf(DISSENT_MARKER);
    if (at >= 0) {
      this.held = '';
      this.tail = text.slice(at + DISSENT_MARKER.length);
      return text.slice(0, at);
    }
    // The end of this chunk may be the beginning of the marker.
    let keep = Math.min(text.length, DISSENT_MARKER.length - 1);
    while (keep > 0 && !DISSENT_MARKER.startsWith(text.slice(-keep))) keep -= 1;
    this.held = keep > 0 ? text.slice(-keep) : '';
    return keep > 0 ? text.slice(0, -keep) : text;
  }

  /** `parsed` is false when Claude sent no readable list, which is not the same as "no disagreements". */
  finish(): { rest: string; dissent: Dissent[]; parsed: boolean } {
    if (this.tail === null) return { rest: this.held, dissent: [], parsed: false };
    const list = parseJson(this.tail.trim());
    if (!Array.isArray(list)) return { rest: this.tail.trimEnd(), dissent: [], parsed: false };
    const dissent = list.flatMap((item) => {
      const parsed = dissentSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
    return { rest: '', dissent, parsed: true };
  }
}

/** Splits a finished answer. `dissent` is missing when Claude sent no readable list. */
export function separateDissent(text: string): { text: string; dissent?: Dissent[] } {
  const splitter = new DissentSplitter();
  const visible = splitter.push(text);
  const { rest, dissent, parsed } = splitter.finish();
  return { text: (visible + rest).trim(), ...(parsed ? { dissent } : {}) };
}

/** What Claude is told when it merges all contributions into the final answer. */
export function finalInstruction(contributions: string, plan: readonly StepId[]): string {
  const reviewed = plan.includes('gemini.critique');
  return `Langkah ini: jawaban akhir untuk Diaz.${
    reviewed
      ? ' Proposalmu sudah dikritik Gemini dan kamu sudah menanggapinya.'
      : ' Kamu dan Gemini sudah menganalisis perintah ini secara terpisah.'
  } Satukan semuanya menjadi satu jawaban yang bisa langsung dipakai.

${contributions}

Cara menyusunnya:
- Jawab tujuan Diaz. Jangan merangkum siapa berkata apa; ambil isi terbaik dari keduanya.
- Pilih berdasarkan bukti dan argumen, bukan karena itu pendapatmu sendiri. Koreksi kesalahan yang kamu temukan di kedua hasil. Kalau temuan Gemini mengubah kesimpulanmu, pakai temuan itu.
- Buka dengan jawaban atau keputusannya dalam 1 sampai 3 kalimat. Setelah itu pakai judul **Fakta**, **Asumsi**, **Rekomendasi**, dan **Langkah implementasi** (bernomor, bisa dikerjakan, dengan ukuran keberhasilan). Lewati judul yang tidak relevan untuk perintah sederhana.
- Kalau Diaz meminta kode, dokumen, atau hitungan, tulis hasil jadinya secara lengkap di sini, sebelum judul-judul tadi.
- Pertahankan sumber yang dikutip Gemini bila klaimnya kamu pakai.

Sesudah jawaban selesai, tulis satu baris persis seperti ini:
${DISSENT_MARKER}
lalu sebuah array JSON berisi perbedaan pendapat yang masih belum terselesaikan antara kamu dan Gemini, dengan bentuk:
[{"topic": "pokok perbedaan", "claude": "posisimu dan alasannya", "gemini": "posisi Gemini dan alasannya", "consequence": "apa yang perlu Diaz putuskan atau uji"}]
Tulis [] bila semua perbedaan sudah selesai. Jangan mengarang perbedaan, dan jangan menyembunyikan yang nyata. Aplikasi menampilkan daftar ini sebagai kartu tersendiri, jadi tidak perlu diulang di dalam jawaban.`;
}
