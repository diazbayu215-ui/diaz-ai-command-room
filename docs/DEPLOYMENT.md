# Deployment

Aplikasi ini membutuhkan hosting yang menjalankan server Node.js. Hosting file statis (GitHub Pages dan sejenisnya) tidak cukup, karena kunci API harus tinggal di server.

| Pilihan | Cocok untuk | Catatan |
| --- | --- | --- |
| **Vercel** | Paling cepat, HTTPS langsung ada, bisa disiapkan dari HP | Untuk mode live, perlu Redis supaya catatan biaya tidak hilang |
| **VPS dengan Docker** | Kendali penuh, biaya tetap, tanpa batas waktu proses | Perlu domain dan sedikit perintah terminal |
| Node.js biasa | Server yang sudah Anda punya | Anda mengurus HTTPS sendiri |

Jalur Vercel dan Docker sudah dijalankan sungguhan dalam mode DEMO; lihat [Pengujian](PENGUJIAN.md).

## Vercel

Paket gratis (Hobby) hanya boleh dipakai untuk keperluan pribadi atau nonkomersial, menurut [aturan Vercel](https://vercel.com/docs/limits/fair-use-guidelines). Untuk pekerjaan perusahaan, pakai paket Pro atau VPS.

1. Simpan proyek ini di repository GitHub. File `.env.local` tidak ikut, karena sudah masuk `.gitignore`. Jangan menulis kunci di file lain, apalagi kalau repository-nya publik.
2. Di [Vercel](https://vercel.com/new), impor repository itu. Vercel mengenali Next.js sendiri; tidak ada yang perlu diubah. Kalau repository-nya tidak ada di daftar, izinkan dulu aplikasi Vercel di GitHub membacanya.
3. Isi **Environment Variables**:

   | Nama | Isi |
   | --- | --- |
   | `ANTHROPIC_API_KEY` | Kunci Claude |
   | `GEMINI_API_KEY` | Kunci Gemini |
   | `APP_PASSCODE` | Kode akses, minimal 8 karakter. Pilih yang sulit ditebak |
   | `SESSION_SECRET` | Minimal 32 karakter acak |

   Dua yang terakhir bisa disalin dari `.env.local` hasil `npm run setup`. Mau mencoba dulu tanpa biaya? Isi dua itu saja dan lewati langkah 4. Aplikasi lalu berjalan sebagai **DEMO**, tetap dengan kode akses.
4. Di tab **Storage** atau **Marketplace**, tambahkan **Upstash for Redis** dan hubungkan ke proyek. Alamat dan tokennya terisi sendiri sebagai `KV_REST_API_URL` dan `KV_REST_API_TOKEN`.
5. Deploy. Setelah mengubah variabel apa pun, lakukan **Redeploy** supaya berlaku. Begitu juga dari DEMO ke live: tambahkan kedua kunci API dan Redis, lalu Redeploy.

Tanpa repository, `npx vercel` di folder proyek juga bisa, lalu `npx vercel --prod`.

### Yang berbeda di Vercel

- **Batas waktu.** Satu permintaan dibatasi 300 detik, batas paket Hobby. Perintah yang lebih lama dilanjutkan otomatis: kalau sisa waktunya tidak cukup untuk langkah berikutnya, server menyerahkan langkah yang sudah selesai dan browser melanjutkan sisanya di permintaan baru. Biarkan halaman terbuka selama perintah panjang berjalan. Paket Pro bisa menaikkan `maxDuration` di `src/app/api/runs/route.ts` (sampai 800 detik) bersama `MAX_RUN_SECONDS`.
- **Banyak server.** Vercel bisa menjalankan beberapa salinan aplikasi. Kalau koneksi HP putus dan tersambung ke salinan lain, langkah yang belum sempat diterima bisa hilang. Aplikasi lalu menawarkan **Lanjutkan**: langkah yang sudah tampil di layar dipakai lagi, yang hilang dikerjakan ulang dan dibayar lagi. Tanpa Redis, **Hentikan** juga hanya berhasil kalau diterima salinan yang sedang bekerja; kalau tidak, aplikasi mengatakan bahwa penghentiannya tidak bisa dipastikan.
- **Wilayah server.** Bawaannya di Amerika Serikat. Untuk pemakaian dari Indonesia, pilih Singapura (`sin1`) di pengaturan Functions, lalu Redeploy.
- **Pembatas permintaan** berlaku per salinan server. Batas anggaran berlaku untuk semuanya kalau Redis terpasang.

## VPS dengan Docker

Butuh VPS dengan Docker, dan domain yang diarahkan ke alamat IP VPS itu (A record).

1. Salin folder proyek ke VPS.
2. Buat `.env.local`. Dengan Node.js: `npm run setup`. Tanpa Node.js: salin `.env.example` menjadi `.env.local`, lalu isi `APP_PASSCODE` dan `SESSION_SECRET` (`openssl rand -base64 32`).
3. Isi `ANTHROPIC_API_KEY` dan `GEMINI_API_KEY` di `.env.local`.
4. Tulis domain Anda di file `.env`, lalu jalankan:

   ```bash
   echo "ROOM_DOMAIN=room.example.com" > .env
   docker compose up -d --build
   ```

Aplikasi terbuka di `https://room.example.com`. Caddy mengurus sertifikat HTTPS dan memperpanjangnya sendiri. Buka port 80 dan 443 di firewall VPS.

```bash
docker compose ps              # keadaan
docker compose logs -f app     # log
docker compose up -d --build   # memperbarui, atau setelah .env.local berubah
```

Catatan biaya ada di volume `usage` dan bertahan saat aplikasi diperbarui. `docker compose down -v` menghapusnya.

### Tanpa Compose

Kalau sudah punya reverse proxy sendiri:

```bash
docker build -t diaz-ai .
docker run -d --name diaz-ai --restart unless-stopped \
  -p 127.0.0.1:3000:3000 --env-file .env.local -v diaz-ai-usage:/data diaz-ai
```

## Node.js biasa

```bash
npm ci
npm run build
npm start -- --port 3000
```

Jalankan lewat pengelola proses (systemd atau pm2) supaya hidup lagi setelah server dimulai ulang, dan simpan folder `.data`.

## Reverse proxy sendiri

Proxy harus:

- meneruskan header `Host` yang asli, `X-Forwarded-For`, dan `X-Forwarded-Proto`. Kalau `Host` tidak bisa diteruskan, isi `APP_ORIGIN=https://room.example.com`;
- tidak menahan jawaban (streaming), dan tidak memutus koneksi yang diam kurang dari 60 detik. Server mengirim tanda hidup setiap 15 detik;
- menerima isi permintaan sampai 5 MB.

Contoh untuk nginx:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $http_host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_read_timeout 60s;
  client_max_body_size 5m;
}
```

## Daftar periksa

- [ ] Alamatnya `https://`.
- [ ] Kode akses diminta saat membuka aplikasi di jendela samaran.
- [ ] Titik Claude dan Gemini hijau.
- [ ] **Pengaturan → Biaya** tidak menulis bahwa catatan hilang saat server dimulai ulang.
- [ ] Batas pemakaian juga dipasang di akun Anthropic dan Google.
- [ ] Di HP Android, aplikasi sudah dipasang ke layar utama.
