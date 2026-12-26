import { startProviderEmulator, type EmulatedCall, type EmulatedReply } from '../emulator/provider-emulator.ts';
import { BRIEF_REPLY, DISSENT_REPLY, stepOf } from '../emulator/room.ts';

/**
 * The two AI providers for the end-to-end tests and for looking at the app without credentials.
 * The app talks to it through the official SDKs, exactly as it would to the real services; only the
 * texts are written by hand. A marker in the command, such as [gemini-gagal-sekali], picks a scenario.
 */
const PORT = Number(process.env.EMULATOR_PORT ?? 4010);

const TEXTS: Record<string, string> = {
  'claude.analysis': `**Inti:** orange peel di lini Anda paling mungkin datang dari cat yang terlalu kental saat menyentuh panel. Perbaiki viskositas dan jarak spray dulu, baru sentuh oven.

### Penyebab yang paling mungkin

1. **Viskositas terlalu tinggi.** Cat tidak sempat merata sebelum solvent menguap.
2. **Atomisasi kurang halus.** Tekanan fluida tinggi dengan tekanan udara rendah menghasilkan butiran besar.
3. **Flash-off terlalu singkat.** Lapisan kedua menutup solvent yang masih terjebak.

### Strategi

| Tahap | Tindakan | Ukuran berhasil |
| --- | --- | --- |
| 1 | Catat viskositas tiap awal shift | Rentang 18 sampai 22 detik, cup Ford 4 |
| 2 | Kunci jarak spray 20 sampai 25 cm | Variasi tebal di bawah 5 mikron |
| 3 | Uji flash-off 8 menit | Cacat turun di 30 panel pertama |

Asumsi: booth memakai cat solvent-based satu komponen. Kalau water-based, rentang viskositasnya berbeda.`,
  'gemini.analysis': `**Pandangan independen:** saya tidak akan mulai dari viskositas. Data suhu dan kelembapan booth belum ada di perintah, padahal keduanya mengubah viskositas efektif sepanjang shift.

- **Suhu booth** (keyakinan tinggi). Kenaikan 5 °C bisa menurunkan viskositas lebih besar daripada penambahan thinner 3%.
- **Kelembapan** (keyakinan sedang). Di atas 75% RH, permukaan cat cepat berkulit dan tekstur kulit jeruk terkunci.
- **Pola cacat** (keyakinan tinggi). Kalau cacat menumpuk di jam tertentu, penyebabnya lingkungan, bukan operator.

**Risiko yang perlu dihitung:** rework satu panel memakan sekitar dua kali waktu proses normal, jadi target pertama sebaiknya *first pass yield*, bukan kecepatan lini.

**Alternatif yang lebih murah:** pasang pencatat suhu dan kelembapan selama satu minggu sebelum mengubah parameter apa pun.`,
  'gemini.critique': `**Kritis:** proposal belum menghitung waktu flash-off terhadap takt time. Tambahan 8 menit bisa memindahkan bottleneck ke conveyor.

**Penting:** angka 18 sampai 22 detik tidak menyebut suhu ukur. Tanpa suhu acuan 25 °C, angka itu tidak bisa dibandingkan antar shift.

**Sudah kuat:** urutan perbaikan dari yang termurah sudah tepat, dan ukuran berhasilnya bisa diperiksa di lantai produksi.`,
  'claude.response': `Diterima: waktu flash-off harus dihitung terhadap takt time. Saya ubah menjadi uji 5 dan 8 menit di luar jam sibuk.

Diterima: viskositas dicatat bersama suhu cat, dengan acuan 25 °C.

Tidak diterima: menunda perbaikan viskositas sampai data satu minggu terkumpul. Pengukurannya murah dan bisa berjalan bersamaan.`,
  'claude.answer': 'Rasio pencampuran yang umum adalah 10 : 1 untuk cat dan hardener, tetapi angka di lembar data teknis cat Anda yang berlaku.\n\n```python\nhardener = cat_gram / 10\n```',
  'gemini.answer': 'Standar yang paling sering dipakai untuk ketebalan lapisan kering adalah **ISO 2808**, dan **ISO 19840** untuk permukaan kasar.',
};

const FINAL = `Mulai dari dua hal yang bisa dikerjakan minggu ini: catat viskositas bersama suhu cat setiap awal shift, dan pasang pencatat suhu serta kelembapan di booth. Dengan dua data itu, Anda tahu apakah orange peel berasal dari cat atau dari lingkungan.

### Fakta
- Viskositas efektif berubah mengikuti suhu, jadi angka tanpa suhu ukur tidak bisa dibandingkan.
- Flash-off yang lebih lama menambah waktu siklus.

### Asumsi
- Cat yang dipakai solvent-based satu komponen.
- Cacat terutama muncul di panel besar.

### Langkah implementasi
1. **Hari 1 sampai 3.** Ukur viskositas dengan cup Ford 4 pada 25 °C. Target 18 sampai 22 detik.
2. **Hari 1 sampai 7.** Catat suhu dan kelembapan booth setiap jam, lalu cocokkan dengan jam munculnya cacat.
3. **Hari 8.** Uji flash-off 5 dan 8 menit pada 30 panel di luar jam sibuk.
4. **Hari 10.** Kunci parameter terbaik ke standar kerja, dan pantau *first pass yield* selama dua minggu.

### Rekomendasi
Jangan mengubah suhu oven sebelum langkah 3 selesai, supaya penyebabnya tidak tercampur.`;

/** Steps that were already asked for once, per command. */
const attempts = new Set<string>();

function scenario(call: EmulatedCall, step: string, reply: EmulatedReply): EmulatedReply {
  const marker = /\[([\w-]+)\][^\n]*/.exec(call.prompt)?.[0];
  if (!marker) return reply;
  const key = `${step} ${marker}`;
  const first = !attempts.has(key);
  attempts.add(key);
  if (marker.includes('[pelan]')) return { ...reply, chunkDelayMs: 160 };
  if (marker.includes('[pelan-sekali]') && first) return { ...reply, chunkDelayMs: 60 };
  if (marker.includes('[gemini-gagal-sekali]') && first && step === 'gemini.analysis') {
    return { failure: { status: 403, type: 'permission_denied', message: 'emulated' } };
  }
  if (marker.includes('[claude-gagal]') && call.agent === 'claude' && step !== 'brief') {
    return { failure: { status: 401, type: 'authentication_error', message: 'emulated' } };
  }
  return reply;
}

/** Small pieces, the way a real answer arrives. */
const pieces = (text: string): string[] => text.match(/[\s\S]{1,24}/g) ?? [];

function answer(call: EmulatedCall): EmulatedReply {
  const step = stepOf(call);
  const paced = { chunkDelayMs: Number(process.env.EMULATOR_CHUNK_MS ?? 4) };
  if (step === 'brief') return { text: JSON.stringify(BRIEF_REPLY), usage: { input: 420, output: 130 } };
  if (step === 'context') return { text: 'Diaz memperbaiki lini painting.', usage: { input: 900, output: 60 } };
  if (step === 'claude.final') {
    const text = `${FINAL}\n\n<<<PERBEDAAN_PENDAPAT>>>\n${JSON.stringify(DISSENT_REPLY)}`;
    return scenario(call, step, { ...paced, thoughts: ['Menimbang kedua analisis'], text: pieces(text), usage: { input: 2_900, output: 900, reasoning: 300 } });
  }
  const thoughts = call.agent === 'claude' ? ['Memetakan penyebab cacat'] : ['**Memeriksa parameter proses**\n\nMembandingkan angka.'];
  const searched = step === 'gemini.answer';
  return scenario(call, step, {
    ...paced,
    thoughts,
    text: pieces(TEXTS[step] ?? 'Selesai.'),
    usage: { input: 1_100, output: 620, reasoning: 240, searches: searched ? 1 : 0 },
    ...(searched
      ? {
          queries: ['standar ketebalan lapisan cat'],
          sources: [
            { title: 'ISO 2808', url: 'https://www.iso.org/standard/70188.html' },
            { title: 'ISO 19840', url: 'https://www.iso.org/standard/57727.html' },
          ],
          searchSuggestions:
            '<style>.chip{display:inline-block;margin:10px 4px;padding:6px 14px;border:1px solid #bbb;border-radius:16px;font:14px sans-serif;color:#1f1f1f;background:#fff;text-decoration:none}</style><a class="chip" href="https://www.google.com/search?q=standar+ketebalan+lapisan+cat">standar ketebalan lapisan cat</a>',
        }
      : {}),
  });
}

const emulator = await startProviderEmulator({ port: PORT, claude: answer, gemini: answer });
console.log(`Provider emulator on ${emulator.url}`);
