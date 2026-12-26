# DIAZ AI COMMAND ROOM

**One Command. Multiple Intelligence. One Result.**

Satu grup chat dengan tiga anggota. Anda mengirim satu perintah, dua AI dari penyedia berbeda mengerjakannya, dan Anda menerima satu hasil akhir.

| Anggota | Peran | Dipanggil lewat |
| --- | --- | --- |
| Diaz | Pemilik, pemberi perintah | |
| Claude | Chief Architect: strategi, solusi teknis, jawaban akhir | API resmi Anthropic (`@anthropic-ai/sdk`) |
| Gemini | Independent Analyst: analisis mandiri, cek fakta, kritik | API resmi Google (`@google/genai`, Interactions API) |

Setiap pesan agent berasal dari satu panggilan API. Kalau salah satu AI gagal, aplikasi mengatakannya dan tidak menampilkan "hasil kolaborasi".

## Mulai cepat

Perlu [Node.js](https://nodejs.org) 22.18 atau lebih baru. Sudah diuji di versi 22, 24, dan 26.

```bash
npm install
npm run setup     # membuat .env.local dan kode akses Anda
npm run build
npm start         # buka http://localhost:3000
```

Tanpa kunci API, aplikasi berjalan sebagai **DEMO**: alurnya sama, tetapi teksnya contoh dan tidak ada AI yang dipanggil. Untuk mode live, isi `ANTHROPIC_API_KEY` dan `GEMINI_API_KEY` di `.env.local`, lalu jalankan ulang `npm start`.

Setelah kunci terisi, `npm run test:live` memeriksa kedua API dengan beberapa panggilan kecil berbayar.

## Mode kerja

| Mode | Yang terjadi | Panggilan API |
| --- | --- | --- |
| QUICK | Satu AI dengan model hemat, dipilih otomatis atau oleh Anda | 1 |
| **TEAM** (bawaan) | Claude dan Gemini menganalisis bersamaan, Claude menyatukan | 4 |
| DEEP REVIEW | Seperti TEAM, ditambah satu putaran kritik dan revisi. Perkiraan biaya ditampilkan dulu | 6 |
| SINGLE | Satu AI pilihan Anda dengan model utamanya | 1 |

Bisa juga langsung dari kolom chat: `@claude`, `@gemini`, `@team`, `@deep`. Percakapan panjang menambah satu panggilan hemat untuk meringkas riwayat.

## Dokumentasi

- [Instalasi](docs/INSTALASI.md): komputer sendiri, dibuka dari HP Android, pemecahan masalah
- [Kunci API, model, dan biaya](docs/KONFIGURASI.md)
- [Deployment](docs/DEPLOYMENT.md): Vercel atau VPS dengan HTTPS
- [Panduan penggunaan](docs/PANDUAN-PENGGUNAAN.md)
- [Arsitektur](docs/ARSITEKTUR.md): alur, keputusan teknis, keamanan, keterbatasan
- [Pengujian](docs/PENGUJIAN.md): cara menjalankan dan hasil terakhir

## Struktur

```
src/
  app/                 halaman, manifest PWA, dan API route (runs, status, usage, auth/login)
  components/          chat, composer, panel, pengaturan, biaya, layar masuk
  config/              env, daftar model, harga, batas aplikasi
  lib/
    agents/            claude.ts, gemini.ts, demo.ts, penerjemah error
    orchestrator/      router.ts, plan.ts, brief.ts, context.ts, roles.ts,
                       collaboration.ts, synthesis.ts, engine.ts
    security/          sesi, pembatas permintaan, pemeriksa asal, log tanpa rahasia
    storage/           IndexedDB dan ekspor
    usage/             biaya, perkiraan, dan batas anggaran
    server/            proses yang sedang berjalan, status, streaming
    client/            keadaan aplikasi di browser
  types/
tests/                 unit, integration, components, e2e, live, dan emulator kedua API
```

## Perintah

| Perintah | Guna |
| --- | --- |
| `npm run dev` | Mode pengembangan |
| `npm run check` | Lint, tipe, test, dan build production |
| `npm run test:e2e` | Test di Chromium: Android, tablet, dan desktop. Sekali saja sebelumnya: `npx playwright install chromium` |
| `npm run test:live` | Panggilan kecil ke API asli. Berbayar |

## Yang perlu diketahui

- **Integrasi live belum dibuktikan dengan kunci sungguhan.** Alur lengkapnya sudah diuji terhadap tiruan kedua API. Jalankan `npm run test:live` setelah kunci Anda terisi. Rinciannya di [Pengujian](docs/PENGUJIAN.md#yang-belum-diuji).
- Riwayat chat hanya tersimpan di browser yang Anda pakai. Ekspor percakapan penting ke Markdown atau JSON.
- Batas biaya bawaan US$5 per hari dan US$50 per bulan. Ubah di `.env.local`.
- Aplikasi ini hanya menulis. Tidak ada alat untuk mengirim email, bertransaksi, trading, menghapus file, atau mengubah sistem lain.
- Keterbatasan lengkapnya ada di [Arsitektur](docs/ARSITEKTUR.md#keterbatasan).
