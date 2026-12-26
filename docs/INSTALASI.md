# Instalasi

Panduan ini untuk menjalankan aplikasi di komputer sendiri (Windows, macOS, atau Linux). Untuk memakainya dari mana saja, lanjutkan ke [Deployment](DEPLOYMENT.md).

## 1. Siapkan Node.js

Pasang [Node.js](https://nodejs.org) versi LTS. Minimal versi 22.18. Periksa dengan:

```bash
node --version
```

## 2. Pasang aplikasi

Buka terminal di folder proyek ini, lalu:

```bash
npm install
npm run setup
```

`npm run setup` membuat file `.env.local` berisi kode akses dan rahasia sesi yang acak, lalu menampilkan kode akses Anda sekali. Kalau `.env.local` sudah ada, isinya tidak diubah; yang kosong saja yang dilengkapi.

## 3. Isi kunci API

Buka `.env.local`, lalu isi dua baris ini. Cara mendapatkan kuncinya ada di [Kunci API, model, dan biaya](KONFIGURASI.md).

```
ANTHROPIC_API_KEY=
GEMINI_API_KEY=
```

Belum punya kunci? Lewati langkah ini. Aplikasi berjalan sebagai **DEMO**: semua layar bisa dicoba, tetapi teksnya contoh dan ditandai DEMO.

Kalau hanya satu kunci yang diisi, mode live tetap berjalan untuk AI itu. TEAM dan DEEP REVIEW membutuhkan keduanya dan akan mengatakannya.

## 4. Jalankan

```bash
npm run build
npm start
```

Buka <http://localhost:3000> dan masuk dengan kode akses. Titik di samping Claude dan Gemini di bagian atas menunjukkan apakah kunci dan modelnya benar-benar diterima.

Setiap kali `.env.local` berubah, hentikan server (Ctrl+C) lalu jalankan `npm start` lagi. Tidak perlu build ulang.

## 5. Buka dari HP Android

1. Pastikan HP dan komputer berada di Wi-Fi yang sama.
2. Cari alamat IP komputer: `ipconfig` di Windows, `ipconfig getifaddr en0` di macOS, `hostname -I` di Linux.
3. Di Chrome HP, buka `http://ALAMAT-IP:3000`, misalnya `http://192.168.1.10:3000`.

Kalau tidak terbuka, izinkan Node.js di firewall komputer untuk jaringan pribadi.

Lewat alamat `http://` seperti ini, chat berfungsi penuh, tetapi aplikasi belum bisa dipasang ke layar utama. Android mensyaratkan HTTPS untuk itu, jadi perlu [deployment](DEPLOYMENT.md).

## Memasang ke layar utama

Setelah aplikasi punya alamat HTTPS:

1. Buka di Chrome Android.
2. Buka **Pengaturan → Umum → Pasang di layar utama**. Kalau tombolnya belum muncul, pakai menu ⋮ di Chrome, lalu **Tambahkan ke layar utama**.

Aplikasi lalu terbuka seperti aplikasi biasa, tanpa bilah browser.

## Memperbarui

```bash
npm install
npm run build
npm start
```

`.env.local`, folder `.data` (catatan biaya), dan percakapan di browser tidak tersentuh.

## Pemecahan masalah

| Yang terlihat | Sebab dan jalan keluar |
| --- | --- |
| Aplikasi menampilkan DEMO padahal kunci sudah diisi | Server masih memakai isi lama. Hentikan, lalu `npm start` lagi. Pastikan nama filenya `.env.local`, bukan `.env.local.txt`. |
| "Kunci API … ditolak" | Kunci salah, dicabut, atau belum punya izin. Buat kunci baru, tempel tanpa spasi. |
| "Model … tidak tersedia untuk kunci Anda" | Pilih model lain di Pengaturan → Model, atau periksa akses model di akun penyedia. |
| "sisa batas harian" atau "Batas harian … sudah tercapai" | Batas anggaran bekerja. Lihat [bagian Biaya](KONFIGURASI.md#biaya). |
| "Terlalu banyak percobaan" saat masuk | Lima kali salah dalam 15 menit. Tunggu, atau mulai ulang server. |
| Layar "Aplikasi terkunci" | Kunci API sudah ada, tetapi `APP_PASSCODE` atau `SESSION_SECRET` kosong. Jalankan `npm run setup`, lalu mulai ulang server. |
| Layar "Pengaturan server salah" | Satu nilai di `.env.local` tidak sah. Nama variabelnya tertulis di layar itu. |
| "Saldo atau kuota API … habis" | Isi saldo atau periksa batas pemakaian di akun Anthropic atau Google. |
| Lupa kode akses | Lihat atau ganti `APP_PASSCODE` di `.env.local`. Menggantinya mengeluarkan semua perangkat. |
| Port 3000 sudah dipakai | `npm start -- --port 3010` |
