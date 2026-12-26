# Arsitektur

## Alur satu perintah

```
Perintah Diaz
   │
   ▼
router.ts    membaca @mention dan mode, lalu menentukan siapa yang bekerja
engine.ts    memeriksa model, harga, dan sisa anggaran; menyisihkan biaya terburuk
   │
   ▼
context      hanya kalau percakapannya panjang: model hemat meringkas bagian lama
brief        model hemat merumuskan tujuan, konteks, batasan, hasil, dan kompleksitas
   │
   ├────────────────────┐
   ▼                    ▼
claude.analysis    gemini.analysis        bersamaan, dengan masukan yang sama persis
   └─────────┬──────────┘
             ▼
gemini.critique  →  claude.response       hanya DEEP REVIEW, satu putaran
             ▼
claude.final                              jawaban akhir dan daftar perbedaan pendapat
```

QUICK dan SINGLE hanya berisi satu langkah: `claude.answer` atau `gemini.answer`.

Rencananya tetap sejak awal (`plan.ts`). Tidak ada agent yang bisa memanggil agent lain, jadi percakapan tanpa akhir tidak mungkin terjadi.

## Modul

| Folder | Isi |
| --- | --- |
| `src/lib/agents` | `claude.ts` dan `gemini.ts` memanggil API resmi. `demo.ts` menggantikan keduanya hanya di mode DEMO. `errors.ts` mengubah error penyedia menjadi kalimat yang aman. |
| `src/lib/orchestrator` | `router.ts`, `plan.ts`, `brief.ts`, `context.ts`, `roles.ts` (peran dan aturan agent), `collaboration.ts` (isi setiap langkah), `synthesis.ts` (jawaban akhir), `engine.ts` (menjalankan semuanya). |
| `src/lib/usage` | Biaya, perkiraan terburuk, dan buku catatan yang menjaga batas anggaran. |
| `src/lib/security` | Sesi, pembatas percobaan, pemeriksa asal permintaan, log yang disensor, pengenal tindakan berisiko. |
| `src/lib/server` | Proses yang sedang berjalan, streaming, validasi, status koneksi. |
| `src/lib/storage` | IndexedDB dan ekspor. |
| `src/lib/client` | Keadaan aplikasi di browser, termasuk menyambung lagi setelah koneksi putus. |
| `src/config` | Environment, daftar model, harga, batas ukuran. |

### API internal

| Endpoint | Guna |
| --- | --- |
| `POST /api/auth/login`, `DELETE /api/auth/login` | Masuk dan keluar |
| `GET /api/status` | Status koneksi kedua penyedia |
| `GET /api/usage` | Pemakaian dan biaya |
| `POST /api/runs` | Menjalankan perintah; hasilnya mengalir sebagai server-sent events |
| `GET /api/runs?id=…&after=…` | Menyambung lagi dari kejadian terakhir yang diterima |
| `DELETE /api/runs?id=…` | Stop Generation |

## Keputusan penting

**Gemini lewat Interactions API.** API ini dievaluasi untuk proyek ini dan dipilih karena pikiran, pencarian, dan teks dilaporkan sebagai langkah terpisah. Karena itu status di layar bisa mengikuti kejadian yang nyata, dan sumber serta jumlah pencarian ikut terbaca. `store: false` dikirim di setiap panggilan, jadi interaksinya tidak disimpan untuk dilanjutkan di sisi Google. Ketentuan data API Google tetap berlaku.

**Claude lewat Messages API dengan streaming.** Judul berpikir dari API mengisi baris status. Teks pembuka yang sama di beberapa langkah ditandai untuk prompt cache, sehingga langkah berikutnya bisa membacanya dengan harga lebih murah.

**Dua analisis yang benar-benar mandiri.** Keduanya menerima teks yang sama sampai huruf terakhir, dan tidak satu pun menerima jawaban yang lain. Baru di langkah berikutnya hasilnya dipertemukan.

**Gagal dengan jujur.** Kalau satu agent gagal, tidak ada jawaban gabungan yang dibuat dari satu pihak. Hasil yang ada tetap tampil dengan keterangan "tidak ada kolaborasi", dan tombol coba lagi mengulang agent yang gagal saja.

**Perbedaan pendapat punya bentuk sendiri.** Claude menutup jawaban akhir dengan daftar yang bisa dibaca mesin. Kalau daftar itu tidak terbaca, aplikasi mengatakannya, bukan menyimpulkan bahwa semua sepakat.

**Konteks yang hemat.** Empat giliran terakhir dikirim utuh, yang lebih lama diringkas sekali oleh model hemat, dengan sasaran sekitar 6.000 token. Catatan percakapan dan preferensi selalu ikut. Server tidak menyimpan percakapan; browser mengirim konteks yang diperlukan di setiap perintah.

**Proses tidak bergantung pada layar HP.** Server menomori setiap kejadian dan terus bekerja saat koneksi putus. Browser meminta kelanjutannya dari nomor terakhir. Perintah yang sama tidak bisa berjalan dua kali.

**Batas anggaran dijaga sebelum, bukan sesudah.** Biaya terburuk disisihkan sebelum panggilan pertama dan diganti biaya nyata begitu datang. Dua perintah bersamaan tidak bisa melewati batas berdua. Kalau catatan biaya tidak terbaca, perintah baru ditolak.

**Hosting dengan batas waktu.** Langkah baru hanya dimulai kalau masih mendapat waktu penuh atau minimal separuh batas dari hosting. Kalau tidak, server menyerahkan hasil sejauh ini dan browser melanjutkannya di permintaan baru.

## Keamanan

| Risiko | Penanganan |
| --- | --- |
| Kunci API bocor | Hanya ada di environment server. Modul server tidak bisa diimpor ke browser. Log menyensor kunci, dan isi perintah tidak ditulis ke log. |
| Orang lain memakai saldo Anda | Semua API route memerlukan sesi. Kunci terpasang tanpa kode akses membuat aplikasi terkunci. |
| Menebak kode akses | 5 percobaan per 15 menit per alamat, 100 untuk semua alamat bersama. |
| Pencurian sesi | Cookie bertanda tangan HMAC, `HttpOnly`, `SameSite=Lax`, dan `Secure` di HTTPS. |
| Permintaan dari situs lain | Pemeriksaan asal untuk semua `POST` dan `DELETE`; halaman tidak bisa dibingkai situs lain. |
| Skrip dari jawaban AI | Markdown ditampilkan tanpa HTML dan tanpa gambar dari luar. Content Security Policy dengan nonce baru di setiap kunjungan. |
| Masukan rusak atau berlebihan | Setiap permintaan divalidasi dan dibatasi ukurannya; isi file dicek, bukan hanya namanya. 10 perintah per menit dan 2 bersamaan. |
| Error yang membocorkan rahasia | Error penyedia diterjemahkan ke kalimat tetap. Rincian teknis hanya ke log server. |
| Perintah tersembunyi di lampiran atau halaman web | Bahan diberi tanda pembatas, dan agent diberi tahu bahwa itu bukan perintah. Ini mengurangi risiko, bukan menghilangkannya. Dampaknya terbatas karena agent tidak punya alat untuk bertindak. |
| Tindakan nyata tanpa izin | Tidak ada kode untuk mengirim email, membeli, bertransaksi, trading, menghapus file Anda, mempublikasikan, atau mengubah sistem produksi. |

## Keterbatasan

- **Riwayat tinggal di satu browser.** Ekspor tersedia, impor belum. Percakapan tidak tersinkron antarperangkat.
- **Satu pemilik, satu kode akses.** Belum ada akun per orang.
- **Hasil yang belum diterima browser disimpan server selama 30 menit** setelah perintah selesai, di memori. Server yang dimulai ulang melupakannya, dan langkah itu harus dibayar lagi.
- **Hosting serverless.** Pembatas permintaan dihitung per salinan server. Tanpa Redis, catatan biaya di server juga hilang saat salinan berganti, dan Stop hanya berhasil kalau diterima salinan yang sedang bekerja.
- **Tanpa HTTPS**, aplikasi tidak bisa dipasang ke layar utama dan halaman offline tidak aktif.
- **Lampiran** paling banyak 4 file dan 3 MB per perintah, tanpa Excel dan Word. Lampiran hanya ikut di perintahnya sendiri; perintah berikutnya mengingat jawabannya, bukan filenya.
- **Pencarian web hanya lewat Gemini.** Claude di sini tidak mencari.
- **Batas anggaran menghitung kasus terburuk**, jadi perintah bisa ditolak padahal biaya sebenarnya kemungkinan muat.
- **Harga API adalah konfigurasi.** Kalau penyedia mengubah harga, sesuaikan `MODEL_PRICES_JSON`.
- **Peringatan tindakan berisiko** mengenali kata-kata yang umum dan bisa melewatkan kalimat yang tidak biasa. Pengaman sebenarnya adalah tidak adanya alat untuk bertindak.
- Yang belum diuji ada di [Pengujian](PENGUJIAN.md#yang-belum-diuji).
