import type { RunMode } from '@/types/agents';
import type { StepId, StepResult, TaskBrief } from '@/types/run';
import { inputsOf } from './plan';
import { quote } from './quote';
import { finalInstruction } from './synthesis';

function bullet(label: string, items: readonly string[]): string {
  return items.length > 0 ? `${label}:\n${items.map((item) => `- ${quote(item)}`).join('\n')}` : '';
}

function renderBrief(brief: TaskBrief): string {
  const lines = [
    `Tujuan: ${quote(brief.goal)}`,
    bullet('Konteks penting', brief.context),
    bullet('Batasan', brief.constraints),
    `Output yang diharapkan: ${quote(brief.expectedOutput)}`,
    `Kompleksitas: ${brief.complexity}`,
    bullet('Bagian pekerjaan', brief.workItems),
    bullet('Harus menunggu persetujuan Diaz', brief.sensitiveActions),
  ];
  return `<pemahaman_tugas>\n${lines.filter(Boolean).join('\n')}\n</pemahaman_tugas>\nKalau pemahaman tugas ini bertentangan dengan perintah asli, perintah asli yang berlaku.`;
}

/**
 * Everything both agents get to see, identical down to the last character. It opens every
 * step of a run, which also lets Claude's prompt cache reuse it.
 */
export function sharedText(input: {
  command: string;
  context: string;
  now: Date;
  timezone: string;
  attachments?: readonly string[];
  brief?: TaskBrief;
}): string {
  const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeStyle: 'short', timeZone: input.timezone }).format(input.now);
  return [
    input.context,
    `Waktu sekarang: ${date} (${input.timezone}).`,
    `<perintah_diaz>\n${quote(input.command)}\n</perintah_diaz>`,
    input.attachments?.length ? `Lampiran dari Diaz: ${input.attachments.map(quote).join(', ')}.` : '',
    input.brief ? renderBrief(input.brief) : '',
    '<batasan>\nBiaya: setiap agen menulis satu kali per langkah, tanpa putaran tambahan. Tulis padat; setiap kata dibayar Diaz.\nKeselamatan: tidak ada tindakan di luar percakapan ini. Semua tindakan nyata menunggu persetujuan Diaz.\n</batasan>',
  ]
    .filter(Boolean)
    .join('\n\n');
}

const RESULT_TITLES: Partial<Record<StepId, string>> = {
  'claude.analysis': 'Analisis Claude',
  'gemini.analysis': 'Analisis independen Gemini',
  'gemini.critique': 'Kritik Gemini atas proposal Claude',
  'claude.response': 'Tanggapan Claude atas kritik Gemini',
};

function renderResults(steps: readonly StepId[], results: ReadonlyMap<StepId, StepResult>): string {
  return steps
    .flatMap((step) => {
      const result = results.get(step);
      if (!result) return [];
      const cut = result.finish === 'truncated' ? ' (terpotong karena batas token)' : '';
      return `<hasil judul="${RESULT_TITLES[step] ?? step}${cut}">\n${quote(result.text)}\n</hasil>`;
    })
    .join('\n\n');
}

export interface InstructionInput {
  plan: readonly StepId[];
  mode: RunMode;
  brief?: TaskBrief;
  results: ReadonlyMap<StepId, StepResult>;
}

const LENGTH =
  'Panjangnya sekitar 250 sampai 450 kata. Kalau perintahnya meminta kode atau dokumen, di langkah ini cukup rancangan, keputusan penting, dan bagian tersulitnya; hasil lengkap ditulis di jawaban akhir.';

/** What one agent has to do in one step, with the earlier results it may see. */
export function stepInstruction(step: StepId, input: InstructionInput): string {
  const { brief, mode } = input;
  const inputs = renderResults(inputsOf(step, input.plan), input.results);
  switch (step) {
    case 'claude.answer':
    case 'gemini.answer':
      return mode === 'quick'
        ? 'Langkah ini: jawab perintah Diaz secara langsung dan ringkas, cukup sepanjang yang dibutuhkan.'
        : 'Langkah ini: kerjakan perintah Diaz sampai tuntas, sendirian. Pakai keahlian yang paling cocok. Untuk kode atau dokumen, tulis hasil jadinya lebih dulu. Untuk analisis atau keputusan, pisahkan fakta, asumsi, dan rekomendasi, lalu tutup dengan langkah implementasi yang jelas.';

    case 'claude.analysis':
      return [
        mode === 'deep' ? 'Langkah ini: proposal awal.' : 'Langkah ini: analisis strategis.',
        `Bekerjalah sebagai ${brief?.claudeSpecialist ?? 'spesialis yang paling cocok'}.`,
        mode === 'deep'
          ? 'Gemini akan memeriksa dan mengkritik proposal ini, jadi tulis klaim, angka, dan alasannya cukup jelas untuk diuji.'
          : 'Gemini mengerjakan perintah yang sama secara terpisah; kamu akan menggabungkan keduanya setelah ini.',
        'Tulis supaya Diaz bisa membacanya sendiri: inti jawabanmu, alasan utamanya, asumsi yang kamu pakai, risiko terbesar, dan langkah yang kamu sarankan.',
        LENGTH,
      ].join(' ');

    case 'gemini.analysis':
      return [
        'Langkah ini: analisis independen.',
        `Bekerjalah sebagai ${brief?.geminiSpecialist ?? 'pemeriksa independen yang paling cocok'}.`,
        'Claude mengerjakan perintah yang sama secara terpisah. Kamu tidak melihat hasilnya, jadi jangan menebaknya.',
        'Cari yang mudah terlewat: fakta yang perlu dicek, angka yang tidak masuk akal, asumsi tersembunyi, risiko, dan cara yang lebih hemat. Beri rekomendasimu sendiri beserta tingkat keyakinannya.',
        LENGTH,
      ].join(' ');

    case 'gemini.critique':
      return `Langkah ini: peer review. Periksa proposal Claude di bawah ini sebagai ${brief?.geminiSpecialist ?? 'pemeriksa independen'}.

${inputs}

Uji fakta, angka, logika, asumsi, risiko, dan biayanya. Untuk setiap keberatan tulis: klaim yang dipersoalkan, apa yang salah dan buktinya, perbaikan yang kamu usulkan, serta bobotnya (Kritis, Penting, atau Kecil). Urutkan dari yang paling berat. Sebutkan juga bagian yang sudah kamu periksa dan ternyata kuat. Kalau ada cara yang lebih efisien, tulis lengkap dengan alasannya. Jangan mencari-cari kesalahan: kalau tidak ada masalah berarti, katakan begitu. Paling banyak 450 kata.`;

    case 'claude.response':
      return `Langkah ini: tanggapi kritik Gemini atas proposalmu.

${inputs}

Tanggapi setiap keberatan satu per satu: diterima, diterima sebagian, atau ditolak, dengan alasannya, dan sebutkan apa yang berubah di proposalmu. Jangan menerima hanya supaya terlihat sepakat, dan jangan menolak hanya untuk membela diri. Akhiri dengan hal yang masih benar-benar kamu perdebatkan. Jangan menulis ulang seluruh proposal; jawaban akhir dibuat di langkah berikutnya. Paling banyak 350 kata.`;

    case 'claude.final':
      return finalInstruction(inputs, input.plan);

    case 'context':
    case 'brief':
      throw new Error(`${step} is a utility step without a collaboration instruction`);
  }
}
