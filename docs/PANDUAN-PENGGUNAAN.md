# Panduan penggunaan

## Memberi perintah

Tulis di kolom chat di bagian bawah layar, lalu tekan tombol kirim. Di komputer, Enter mengirim dan Shift+Enter membuat baris baru. Di HP, Enter membuat baris baru.

Contoh:

> Analisis bagaimana cara meningkatkan efisiensi proses painting dan mengurangi defect orange peel.

Yang terjadi di mode TEAM:

1. **Pemahaman tugas.** Tujuan, batasan, dan hasil yang diharapkan dirumuskan. Tekan **Pemahaman tugas** untuk memeriksa apakah perintah Anda dipahami dengan benar.
2. **Claude dan Gemini menganalisis bersamaan.** Keduanya menerima perintah dan konteks yang sama, tetapi tidak melihat jawaban satu sama lain.
3. **Jawaban akhir.** Claude menyatukan keduanya dan memisahkan fakta, asumsi, rekomendasi, dan langkah implementasi.
4. **Perbedaan pendapat.** Kalau kedua AI tetap tidak sepakat, pendapat masing-masing dan hal yang perlu Anda putuskan tampil terpisah.

Status seperti "Berpikir", "Mencari di web", atau "Mereview proposal Claude" berasal dari proses di server, bukan animasi.

## Memilih mode

Tekan nama mode di dalam kotak chat, misalnya **TEAM**.

| Mode | Pakai saat |
| --- | --- |
| **QUICK** | Pertanyaan sederhana. Satu AI, model hemat. Gemini dipilih otomatis kalau perintahnya butuh informasi terkini, selain itu Claude. |
| **TEAM** | Pekerjaan sehari-hari. |
| **DEEP REVIEW** | Keputusan penting. Gemini mengkritik proposal Claude, Claude menanggapi, lalu menyusun jawaban akhir. Biaya tertinggi ditampilkan dan Anda setujui dulu. |
| **SINGLE** | Anda ingin satu AI tertentu dengan model utamanya. |

Untuk satu perintah saja, sebut agent di dalam teks:

| Tulis | Yang bekerja |
| --- | --- |
| `@claude` | Hanya Claude |
| `@gemini` | Hanya Gemini |
| `@team` | Keduanya, seperti mode TEAM |
| `@deep` | DEEP REVIEW |

DEEP REVIEW berisi tepat satu putaran kritik. Kalau ingin putaran lagi, kirim perintah lanjutan dengan `@deep`.

## Lampiran

Paling banyak empat file, total 3 MB: gambar, PDF, dan file teks (CSV, JSON, Markdown, kode). Foto diperkecil otomatis dan data lokasinya dibuang. Simpan file Excel sebagai CSV dan file Word sebagai PDF lebih dulu.

## Menghentikan dan mengulang

- **Hentikan** memutus panggilan ke kedua API. Token yang sudah terpakai tetap ditagih penyedia dan dicatat sebagai perkiraan.
- **Lanjutkan** meneruskan dari langkah terakhir. Langkah yang sudah tampil sebagai selesai tidak dikirim ulang dan tidak dibayar dua kali.
- Kalau satu AI gagal, hasil AI lainnya tetap ada dan ditandai sebagai hasil satu AI. **Coba lagi Gemini** atau **Coba lagi Claude** mengulang yang gagal saja.
- Menutup aplikasi tidak menghentikan perintah. Buka lagi paling lambat 30 menit setelah perintah selesai, dan hasilnya menyusul. Lewat dari itu, server sudah melupakannya; langkah yang belum sempat tampil harus diulang dengan **Lanjutkan** dan dibayar lagi.

## Yang diingat kedua agent

| Isi | Diatur di |
| --- | --- |
| Percakapan terakhir, dan ringkasan percakapan yang lebih lama | Otomatis, per percakapan |
| **Catatan percakapan**: fakta yang selalu ikut dikirim, misalnya "Target cacat di bawah 2%" | Menu percakapan (tombol ⋯ di samping judul) |
| **Tentang Anda**: dibaca di semua percakapan | Pengaturan → Agent |
| Instruksi khusus untuk Claude atau Gemini | Pengaturan → Agent |

Ringkasan yang dipakai agent bisa Anda baca di menu percakapan. Setiap percakapan terpisah; isi percakapan A tidak ikut ke percakapan B.

## Percakapan

Di HP, tekan tombol daftar di kiri atas untuk membuka atau membuat percakapan. Di layar lebar, daftarnya selalu tampil. Menu percakapan (⋯) berisi ganti judul, catatan, **Ekspor Markdown**, **Ekspor JSON**, dan **Hapus percakapan**. Menghapus bersifat permanen.

Percakapan tersimpan di browser yang Anda pakai saja. Percakapan di HP tidak muncul di laptop, dan membersihkan data browser menghapusnya. Ekspor yang penting.

## Biaya

**Pengaturan → Biaya** menampilkan pemakaian hari ini dan bulan ini, biaya per agent, grafik 14 hari, rata-rata per mode, dan panggilan terakhir. Tekan **Rincian** di bawah sebuah jawaban untuk melihat token dan biaya setiap langkah.

Peringatan muncul pada 80% dari batas. Perintah yang bisa melewati batas ditolak sebelum API dipanggil. Penjelasannya ada di [Biaya](KONFIGURASI.md#cara-batas-bekerja).

## Pencarian web

Gemini memakai Google Search kalau perintahnya butuh informasi terkini. Sumbernya tampil sebagai tautan di bawah jawaban. Atur di **Pengaturan → Agent → Pencarian web oleh Gemini**: Otomatis, Selalu, atau Mati.

## Yang tidak dilakukan aplikasi ini

Claude dan Gemini di sini hanya menulis. Mereka tidak bisa mengirim email, membeli, bertransaksi, trading, menghapus file, mempublikasikan, atau mengubah sistem produksi. Kalau perintah Anda memintanya, aplikasi memberi tahu bahwa tindakan itu tetap Anda putuskan dan lakukan sendiri, dan agent menyiapkan bahannya di bawah judul **Perlu persetujuan Diaz**.

Jawaban AI bisa keliru. Periksa angka dan klaim penting sebelum dipakai, terutama untuk keselamatan, keuangan, dan produksi.
