# Pengujian

## Hasil terakhir

Dijalankan pada 26 Desember 2026, Node.js 22.24.0, Linux.

| Pemeriksaan | Hasil |
| --- | --- |
| ESLint dan TypeScript | Tanpa error |
| Unit, integrasi, dan komponen | 506 dari 506 lulus (42 file) |
| Build production | Berhasil |
| Browser (Chromium) terhadap build production | 39 dari 39 lulus |
| API asli, dengan kunci yang sengaja salah | 2 dari 2 lulus: Anthropic dan Google menolak, aplikasi menjelaskannya dengan benar |
| API asli, dengan kunci yang sah | **Belum dijalankan**, 8 tes dilewati karena tidak ada kunci di lingkungan pembuatan |

Semua tes yang lulus, kecuali dua baris ke API asli, memakai tiruan kedua API (`tests/emulator`). Aplikasi dan kedua SDK resmi bekerja seperti biasa dan mengirim permintaan HTTP sungguhan ke tiruan itu; jawabannya ditulis tangan. Tes ini membuktikan alur, bentuk permintaan, dan penanganan gangguan. Tes ini tidak membuktikan mutu jawaban model, dan tidak menggantikan panggilan live.

## Menjalankan

| Perintah | Isi |
| --- | --- |
| `npm run check` | Lint, tipe, semua test, dan build production |
| `npm run test:e2e` | Test di browser. Sekali saja sebelumnya: `npx playwright install chromium` |
| `npm run test:live` | API asli, dengan kunci dari `.env.local` |

`npm run test:live` berbayar: paling banyak sekitar US$1,1 menurut harga yang dikonfigurasi, dan biasanya jauh lebih kecil karena jawabannya pendek. Biayanya dicetak di akhir. Isinya: satu jawaban pendek dari keempat model bawaan, pembacaan gambar, PDF, dan CSV oleh kedua AI, satu pencarian Google, dan satu perintah TEAM lengkap.

## Cakupan

| Yang diminta | Diuji di |
| --- | --- |
| Claude provider | `tests/integration/claude.test.ts` |
| Gemini provider | `tests/integration/gemini.test.ts` |
| Eksekusi paralel | `tests/integration/orchestrator.test.ts`: kedua agent mulai bersamaan |
| Agent timeout | `claude.test.ts`, `gemini.test.ts` |
| Kegagalan penyedia | `claude.test.ts`, `gemini.test.ts`, `orchestrator.test.ts`, `tests/e2e/trouble.spec.ts` |
| Retry | `orchestrator.test.ts`, `room-store.test.ts`, `trouble.spec.ts`: hanya agent yang gagal yang diulang |
| Pengiriman konteks | `orchestrator.test.ts` (kedua agent menerima konteks yang sama persis), `tests/unit/context.test.ts`, `tests/e2e/team.spec.ts` |
| Sintesis | `tests/unit/synthesis.test.ts`, `orchestrator.test.ts`, `team.spec.ts` |
| Peer review | `orchestrator.test.ts` (tepat satu putaran), `tests/e2e/deep.spec.ts` |
| Keamanan | `tests/unit/{session,request-guard,rate-limit,run-schema,redact,proxy}.test.ts`, `tests/integration/api.test.ts`, `tests/e2e/security.spec.ts` |
| Tampilan mobile | `tests/e2e/layout.spec.ts` di 320×568, Pixel 7, Galaxy Tab S9, dan desktop 1440×900 |
| Anggaran | `tests/unit/{cost,estimate,usage-ledger}.test.ts` |

Dari 39 test browser, 26 berjalan di layar Pixel 7, 3 di layar 320×568, 3 di tablet, 6 di desktop, dan 1 untuk masuk.

## Pemeriksaan tambahan yang dilakukan manual

| Yang dicoba | Hasil |
| --- | --- |
| Pemasangan dari ZIP di folder kosong: `npm install`, `npm run setup`, `npm run check`, dan test browser | Semua lulus |
| Lanjutannya: `npm start`, masuk dengan kode akses yang baru dibuat, lalu satu perintah di mode DEMO | Berhasil |
| Image Docker dari `Dockerfile` | Sehat, berjalan tanpa hak root, tidak berisi file `.env`. Masuk dan satu perintah TEAM berhasil. Catatan biaya bertahan setelah container diganti |
| `docker compose` dengan Caddy di `https://localhost`, mode DEMO | HTTP dialihkan ke HTTPS, cookie `Secure`, jawaban tetap mengalir |
| Contoh nginx di [Deployment](DEPLOYMENT.md#reverse-proxy-sendiri) | Masuk dan satu perintah TEAM berhasil, jawaban tetap mengalir |
| Alamat `http://` lewat IP jaringan | Masuk dan satu perintah TEAM berhasil |

Semuanya memakai tiruan API atau mode DEMO.

## Yang belum diuji

- **Panggilan yang berhasil ke Claude dan Gemini asli.** Jalankan `npm run test:live` setelah kunci terisi. Sebelum itu, integrasi live belum terbukti.
- **Pemasangan di Vercel**, dan Redis asli dari Upstash. Redis diuji dengan tiruan REST-nya.
- **Domain publik** dengan sertifikat Let's Encrypt.
- **HP Android sungguhan.** Yang dipakai adalah Chromium dengan ukuran layar dan sentuhan Pixel 7.
- **iPhone, Safari, dan Firefox.**
