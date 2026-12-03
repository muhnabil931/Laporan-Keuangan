# Telegram bridge untuk Laporan Keuangan

Bot menerima catatan privat lalu aplikasi web mengambil antrean saat dibuka. Token BotFather hanya disimpan sebagai secret pada Cloudflare Worker. `telegram-worker.js` adalah penghubung serverless tambahan; GitHub Pages sendiri tidak dapat menerima webhook Telegram karena hanya melayani file statis.

## Siapkan bot dan Worker

1. Buat bot lewat `@BotFather`, simpan tokennya, dan catat username bot.
2. Buat Cloudflare Worker baru dari `telegram-worker.js` dan buat KV namespace. Ikat namespace itu ke Worker dengan nama binding `TX_QUEUE`.
3. Tambahkan Worker variables/secrets berikut pada pengaturan Worker:
   - `TG_BOT_TOKEN` — token dari BotFather (secret).
   - `TG_WEBHOOK_SECRET` — rahasia acak yang hanya berisi huruf, angka, `_` atau `-`.
   - `TG_ALLOWED_USERS` — daftar Telegram user ID yang diizinkan, pisahkan dengan koma. Kirim pesan ke bot sekali; untuk pengguna yang belum diizinkan bot akan membalas ID mereka.
   - `APP_ACCESS_KEY` — kunci acak panjang yang sama-sama akan dimasukkan pada aplikasi web di kedua perangkat.
4. Deploy Worker. Atur webhook dengan membuka URL berikut, ganti nilai placeholder dengan token, URL Worker dan webhook secret:

   ```text
   https://api.telegram.org/bot<TG_BOT_TOKEN>/setWebhook?url=<WORKER_URL>/webhook&secret_token=<TG_WEBHOOK_SECRET>
   ```

   Telegram mengirim pembaruan bot ke webhook HTTPS dan mengirim secret token pada header untuk autentikasi. [Dokumentasi webhook Telegram](https://core.telegram.org/bots/webhooks).
5. Pada aplikasi, halaman **Pengaturan → Koneksi Telegram**, isi URL Worker, `APP_ACCESS_KEY`, dan username bot. Lakukan pada tiap perangkat. Aplikasi memeriksa antrean setiap 15 detik selama halaman terbuka; data yang masuk kemudian ikut sinkron melalui Firebase bila koneksi Firebase juga diaktifkan.

## Format pesan

Kirim pesan privat ke bot dengan format:

```text
/catat pengeluaran 50000 Makanan Kas_Tunai makan siang
/catat pemasukan 1500000 Gaji BNI gaji bulan ini
/catat pengeluaran 50000 Makanan Kas_Tunai 2026-12-03 makan siang (tanggal opsional)
```

Jenis yang didukung: `pemasukan` dan `pengeluaran`. Nominal bilangan bulat rupiah. Kategori ditulis satu kata (gunakan `_` jika perlu); akun harus cocok dengan nama akun di aplikasi, dan spasi akun diganti `_` (contoh `Bank_Jago`). Balasan bot mengonfirmasi catatan diterima. Bot ini tidak mengubah saldo langsung; aplikasi mengambil catatan ke transaksi saat terbuka.

Amankan Worker dengan membatasi user ID dan jangan membagikan `APP_ACCESS_KEY` atau token bot. Rotasi secret dan token jika pernah terekspos. Untuk keamanan tambahan, gunakan Firebase dengan aturan login seperti petunjuk README utama.
