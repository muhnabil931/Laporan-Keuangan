# Telegram bridge untuk Laporan Keuangan

Bot menerima pesan biasa di chat privat, lalu aplikasi web mengambil antrean saat dibuka. Token BotFather hanya disimpan sebagai secret pada Cloudflare Worker. `telegram-worker.js` adalah penghubung serverless tambahan; GitHub Pages tidak dapat menerima webhook Telegram karena hanya melayani file statis.

## Siapkan bot dan Worker

1. Buat bot lewat `@BotFather`, simpan tokennya, dan catat username bot.
2. Buat Cloudflare Worker dari `telegram-worker.js` dan buat KV namespace. Ikat namespace itu ke Worker dengan nama binding `TX_QUEUE`.
3. Tambahkan Worker variables/secrets:
   - `TG_BOT_TOKEN` — token dari BotFather (secret).
   - `TG_WEBHOOK_SECRET` — rahasia acak berisi huruf, angka, `_` atau `-`.
   - `TG_ALLOWED_USERS` — daftar Telegram user ID yang diizinkan, pisahkan dengan koma. Kirim pesan ke bot sekali; untuk pengguna yang belum diizinkan bot membalas ID mereka.
   - `APP_ACCESS_KEY` — kunci acak panjang yang sama dengan yang dimasukkan ke aplikasi web.
4. Deploy Worker. Atur webhook dengan membuka URL berikut dan mengganti placeholder:

   ```text
   https://api.telegram.org/bot<TG_BOT_TOKEN>/setWebhook?url=<WORKER_URL>/webhook&secret_token=<TG_WEBHOOK_SECRET>
   ```

5. Pada aplikasi, halaman **Pengaturan → Koneksi Telegram**, isi URL Worker, `APP_ACCESS_KEY`, dan username bot. Simpan. Aplikasi akan mengirim daftar akun/kategori terbarunya ke Worker secara otomatis. Ulangi pada perangkat pasangan.

## Catat lewat pesan biasa

Kirim pesan tanpa perintah `/catat` dan tanpa mengganti spasi dengan underscore:

```text
pengeluaran 50000 Makanan Kas Tunai makan siang
pemasukan 1500000 Gaji BNI gaji bulan ini
pengeluaran 50000 Makanan Kas Tunai 2026-12-03 makan siang
```

Struktur pesan: **jenis nominal kategori akun catatan**. Jenis yang didukung: `pemasukan` dan `pengeluaran` (juga `masuk`/`keluar`). Nominal bilangan bulat rupiah; pemisah ribuan seperti `50.000` juga diterima. Tanggal opsional diletakkan setelah nama akun dengan format `YYYY-MM-DD`. Bot mencocokkan kategori dan nama akun dari aplikasi, termasuk nama yang terdiri dari beberapa kata. Catatan adalah semua teks setelah akun/tanggal.

Balasan bot mengonfirmasi pesan diterima. Catatan masuk ke tabel transaksi ketika aplikasi terbuka dan mengambil antrean. Untuk menyebarkannya ke perangkat lain, aktifkan pula sinkronisasi Firebase.

## Setelah mengubah kode

Jika memperbarui integrasi, unggah `index.html` dan `sw.js` ke GitHub Pages, lalu deploy ulang `telegram-worker.js` di Cloudflare. Atur ulang webhook hanya bila URL Worker atau `TG_WEBHOOK_SECRET` berubah.

Jangan membagikan `APP_ACCESS_KEY`, token bot, atau webhook secret. Batasi akses dengan daftar Telegram user ID.
