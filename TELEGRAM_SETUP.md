# Telegram di Cloudflare Worker Free

File `telegram-worker.js` adalah webhook Telegram tanpa Firebase Cloud Functions. Worker memakai akun Firebase khusus sebagai anggota keluarga untuk mengakses Firestore REST API. Token bot dan kata sandi akun Worker perlu disimpan sebagai **Secrets** terenkripsi di Cloudflare Dashboard.

Ikuti seluruh langkah pada [Panduan Pemasangan Gratis](PANDUAN_PEMASANGAN.md), khususnya bagian D. Proses ringkasnya:

1. Buat bot melalui @BotFather.
2. Buat akun Firebase khusus bot, lalu gabungkan akun itu ke keluarga melalui kode undangan.
3. Buat Cloudflare Worker pada paket Free, lalu salin isi `telegram-worker.js` ke editor Worker.
4. Tambahkan variables `FIREBASE_PROJECT_ID` dan `FIREBASE_API_KEY`, serta secrets `FIREBASE_BOT_EMAIL`, `FIREBASE_BOT_PASSWORD`, `TELEGRAM_BOT_TOKEN`, dan `TELEGRAM_WEBHOOK_SECRET`.
5. Daftarkan URL Worker ke Telegram memakai `setWebhook` dan secret yang sama.
6. Tautkan chat Telegram di Pengaturan aplikasi.

Contoh pesan: `makan siang 45 ribu`, `bensin 100.000`, `gaji 7,5 juta`. Bot hanya menerima chat pribadi. Kata kunci pemasukan mencakup gaji, bonus, usaha, dan pemasukan; pesan lainnya dianggap pengeluaran. Transfer belum tersedia lewat bot.

Cloudflare Workers Free memiliki batas pemakaian; jika batas terlampaui, Worker menolak permintaan sampai kuota tersedia lagi. Firebase Spark juga membatasi kuota Firestore. Jangan upgrade ke Workers Paid atau Firebase Blaze jika ingin tetap tanpa billing.
