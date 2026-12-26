import type { EmulatedCall, EmulatedReply, Responder } from './provider-emulator.ts';

/** Which step of the orchestration a call belongs to, read from the prompt the way a model would. */
export function stepOf(call: EmulatedCall): string {
  const { prompt } = call;
  if (prompt.includes('Kamu koordinator tugas')) return 'brief';
  if (prompt.includes('Kamu pencatat')) return 'context';
  const instruction = /Langkah ini: ([^.\n]+)/.exec(prompt.slice(prompt.lastIndexOf('Langkah ini:')))?.[1] ?? '';
  if (instruction.startsWith('jawaban akhir')) return 'claude.final';
  if (instruction.startsWith('peer review')) return 'gemini.critique';
  if (instruction.startsWith('tanggapi kritik')) return 'claude.response';
  if (instruction.startsWith('proposal awal') || instruction.startsWith('analisis strategis')) return 'claude.analysis';
  if (instruction.startsWith('analisis independen')) return 'gemini.analysis';
  return `${call.agent}.answer`;
}

export const BRIEF_REPLY = {
  goal: 'Mengurangi cacat orange peel',
  context: ['Lini painting plastik'],
  constraints: ['Tanpa mesin baru'],
  expected_output: 'Rencana perbaikan bertahap',
  complexity: 'kompleks',
  work_items: ['Petakan penyebab', 'Rancang uji coba'],
  claude_specialist: 'Manufacturing Consultant',
  gemini_specialist: 'Process Quality Analyst',
  needs_search: false,
  sensitive_actions: [],
};

export const DISSENT_REPLY = [
  {
    topic: 'Tekanan udara spray gun',
    claude: 'Mulai dari 2,5 bar karena transfer efficiency lebih tinggi.',
    gemini: 'Mulai dari 3 bar karena atomisasi lebih halus.',
    consequence: 'Uji keduanya pada panel contoh sebelum mengubah standar.',
  },
];

/** Plausible answers for every step, so tests can check who received what. */
export const ROOM_REPLIES: Record<string, EmulatedReply> = {
  brief: { text: JSON.stringify(BRIEF_REPLY), usage: { input: 400, output: 120 } },
  context: { text: 'RINGKASAN: Diaz memperbaiki lini painting di Bekasi.', usage: { input: 900, output: 60 } },
  'claude.answer': { text: ['Jawaban ', 'langsung ', 'Claude.'], usage: { input: 300, output: 80 } },
  'gemini.answer': { text: ['Jawaban ', 'langsung ', 'Gemini.'], usage: { input: 300, output: 80, reasoning: 20 } },
  'claude.analysis': {
    thoughts: ['Memetakan penyebab cacat'],
    text: ['**Inti:** viskositas cat ', 'terlalu tinggi ', 'saat penyemprotan.'],
    usage: { input: 1_000, output: 500, reasoning: 200 },
  },
  'gemini.analysis': {
    thoughts: ['**Memeriksa parameter proses**\n\nMembandingkan angka.'],
    text: ['- Suhu booth belum tercatat ', '(keyakinan: tinggi).'],
    usage: { input: 1_000, output: 400, reasoning: 300 },
  },
  'gemini.critique': { text: '**Kritis:** proposal belum menghitung waktu flash-off.', usage: { input: 1_600, output: 300, reasoning: 200 } },
  'claude.response': { text: 'Diterima: flash-off ditambahkan 8 menit.', usage: { input: 1_900, output: 200 } },
  'claude.final': {
    text: [
      'Turunkan viskositas dan catat suhu booth.\n\n**Fakta**\n- Cacat muncul ',
      'di panel besar.\n\n**Langkah implementasi**\n1. Ukur viskositas.\n\n<<<PERBEDAAN',
      `_PENDAPAT>>>\n${JSON.stringify(DISSENT_REPLY)}`,
    ],
    usage: { input: 2_400, output: 700, reasoning: 250 },
  },
};

/** Answers every step normally, except for the overrides. */
export function room(overrides: Record<string, EmulatedReply | Responder> = {}): Responder {
  return (call) => {
    const step = stepOf(call);
    const reply = overrides[step] ?? ROOM_REPLIES[step];
    if (!reply) throw new Error(`No reply for step ${step}`);
    return typeof reply === 'function' ? reply(call) : reply;
  };
}
