# Kunci API, model, dan biaya

Semua pengaturan server ada di `.env.local` (komputer sendiri, Docker) atau di menu Environment Variables milik hosting. Daftar lengkap beserta nilai bawaannya ada di [`.env.example`](../.env.example).

## Kunci API

### Claude

1. Masuk ke [Claude Console](https://platform.claude.com) dan pastikan akun punya saldo API. Langganan aplikasi Claude tidak termasuk API.
2. Buka **Settings → API keys**, lalu buat kunci baru.
3. Tempel sebagai `ANTHROPIC_API_KEY`.

### Gemini

1. Masuk ke [Google AI Studio](https://aistudio.google.com).
2. Pilih **Get API key**, lalu buat kunci.
3. Tempel sebagai `GEMINI_API_KEY`.

Gemini 4 Neon dan Gemini 4 Carbon membutuhkan akun API berbayar. Model bawaannya tidak.

### Menjaga kunci

- Kunci hanya dibaca oleh server. Browser tidak pernah menerimanya, dan log menyensornya.
- Jangan menaruh kunci di kode, di chat, atau di file selain `.env.local`. File itu sudah masuk `.gitignore`.
- Kalau kunci mungkin bocor, cabut di akun penyedia, buat yang baru, lalu ganti di `.env.local`.
- Pasang juga batas pemakaian di akun Anthropic dan Google. Itu lapisan kedua di luar aplikasi ini.

### Memeriksa

- Titik status di bagian atas aplikasi memeriksa kunci dan model tanpa biaya.
- `npm run test:live` mengirim beberapa panggilan kecil ke kedua API: jawaban, streaming, lampiran, Google Search, dan satu perintah TEAM. Tes ini berbayar. Biayanya dicetak di akhir, dan perintah TEAM ditolak kalau bisa melebihi US$0,75.

## Kode akses

`APP_PASSCODE` (minimal 8 karakter) diminta saat masuk. `SESSION_SECRET` (minimal 32 karakter acak) menandatangani sesi. `npm run setup` membuat keduanya. Mengganti salah satunya mengeluarkan semua perangkat.

Kalau kunci API terpasang tanpa kode akses, aplikasi mengunci diri, supaya orang lain tidak bisa memakai saldo Anda.

## Model

| Variabel | Bawaan | Dipakai untuk |
| --- | --- | --- |
| `CLAUDE_MODEL` | `claude-opus-5-6` | Analisis, tanggapan, dan jawaban akhir |
| `CLAUDE_FAST_MODEL` | `claude-haiku-5-5` | QUICK, pemahaman tugas, ringkasan |
| `GEMINI_MODEL` | `gemini-helium` | Analisis dan kritik |
| `GEMINI_FAST_MODEL` | `gemini-3.5-flash-lite` | QUICK, dan cadangan untuk pemahaman tugas |

Model juga bisa dipilih di aplikasi, di **Pengaturan → Model**, tanpa mengubah server.

Menambah model baru tidak perlu mengubah kode. Contoh:

```
EXTRA_CLAUDE_MODELS=nama-model-baru
MODEL_PRICES_JSON={"nama-model-baru":{"input":4,"cachedInput":0.4,"output":20}}
```

Harga dalam USD per 1 juta token. Model tanpa harga ditolak, karena batas anggaran tidak bisa menjaganya.

Dua hal tentang model Claude bawaan:

- **Penyimpanan data 30 hari.** Claude Opus 5.6 mensyaratkan Anthropic menyimpan data API selama 30 hari. Kalau akun Anda memakai perjanjian tanpa retensi data, pakai `CLAUDE_MODEL=claude-opus-5-5`; harganya sama.
- **Model pengganti saat ditolak.** Kalau sistem keamanan Claude menolak suatu permintaan, Anthropic boleh meneruskannya ke model Claude lain. Aplikasi menampilkan model yang akhirnya menjawab dan menghitung biayanya. Haiku tidak memakai fitur ini.

## Biaya

| Variabel | Bawaan | Arti |
| --- | --- | --- |
| `DAILY_BUDGET_USD` | 5 | Batas keras per hari |
| `MONTHLY_BUDGET_USD` | 50 | Batas keras per bulan |
| `BUDGET_WARNING_RATIO` | 0.8 | Peringatan muncul di 80% |
| `BUDGET_TIMEZONE` | Asia/Jakarta | Menentukan kapan hari dan bulan berganti |
| `CLAUDE_MAX_OUTPUT_TOKENS` | 16000 | Token keluar per langkah, termasuk berpikir |
| `GEMINI_MAX_OUTPUT_TOKENS` | 32768 | Sama, untuk Gemini |

### Cara batas bekerja

Sebelum memanggil API, server menghitung biaya **terburuk** perintah itu, yaitu kalau setiap langkah menulis sampai batas tokennya. Perintah ditolak kalau sisa anggaran tidak cukup untuk kasus terburuk itu, sehingga batas tidak terlewati.

Dengan pengaturan bawaan, kasus terburuk untuk perintah pendek kira-kira US$1,3 untuk TEAM dan US$2,6 untuk DEEP REVIEW. Akibatnya:

- Biaya sebenarnya biasanya jauh di bawah angka itu. Rata-rata sebenarnya tampil di **Pengaturan → Biaya** setelah ada perintah yang selesai.
- Perintah TEAM bisa ditolak saat sisa batas harian tinggal sekitar US$1,3, walaupun kemungkinan besar biayanya lebih kecil. Naikkan `DAILY_BUDGET_USD`, atau turunkan batas token keluar.

Di aplikasi, **Pengaturan → Biaya → Batas saya** hanya bisa memperketat batas server, tidak melonggarkannya.

### Dari mana angka biayanya

Biaya = jumlah token yang dilaporkan penyedia × harga yang dikonfigurasi. Tagihan resmi tetap dari Anthropic dan Google.

| Harga | Sumber | Diperiksa |
| --- | --- | --- |
| Claude | [Halaman harga Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) | 26 Desember 2026 |
| Gemini | [Cookbook resmi Google](https://github.com/google-gemini/cookbook/blob/main/examples/Cost_Estimation_And_Health_Monitoring.ipynb) | 26 Desember 2026 |
| Google Search | US$14 per 1.000 pencarian, menurut [halaman harga Gemini](https://ai.google.dev/gemini-api/docs/pricing) | 26 Desember 2026, lewat hasil pencarian; halamannya sendiri belum dibuka |

Jatah pencarian gratis dari Google diabaikan, jadi perkiraan bisa sedikit lebih tinggi daripada tagihan. Kalau harga berubah, timpa dengan `MODEL_PRICES_JSON` dan `GEMINI_SEARCH_USD_PER_1000`.

### Tempat catatan biaya

| Tempat aplikasi berjalan | Catatan disimpan di | Bertahan setelah server dimulai ulang |
| --- | --- | --- |
| Komputer atau VPS | Folder `.data` (`DATA_DIR`) | Ya |
| Docker | Volume `/data` | Ya |
| Vercel dan sejenisnya, dengan Redis | Upstash Redis | Ya |
| Vercel dan sejenisnya, tanpa Redis | Memori | Tidak |

Tanpa penyimpanan tetap, browser ikut mengingat pemakaian Anda dan mengirimkannya ke server sebagai pengaman, tetapi pasanglah Redis kalau batas anggaran penting bagi Anda.
