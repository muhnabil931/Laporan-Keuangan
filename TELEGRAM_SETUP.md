# Telegram di Cloudflare Worker Free

File `telegram-worker.js` adalah webhook Telegram tanpa Firebase Cloud Functions. Worker memakai akun Firebase khusus sebagai anggota keluarga untuk mengakses Firestore REST API. Token bot dan kata sandi akun Worker perlu disimpan sebagai **Secrets** terenkripsi di Cloudflare Dashboard.

Ikuti seluruh langkah pada [Panduan Pemasangan Gratis](PANDUAN_PEMASANGAN.md), khususnya bagian D. Proses ringkasnya:

1. Buat bot melalui @BotFather.
2. Buat akun Firebase khusus bot, lalu gabungkan akun itu ke keluarga melalui kode undangan.
3. Buat Cloudflare Worker pada paket Free, lalu salin isi `telegram-worker.js` ke editor Worker.
4. Tambahkan variables `FIREBASE_PROJECT_ID` dan `FIREBASE_API_KEY`, serta secrets `FIREBASE_BOT_EMAIL`, `FIREBASE_BOT_PASSWORD`, `TELEGRAM_BOT_TOKEN`, dan `TELEGRAM_WEBHOOK_SECRET`.
5. Daftarkan URL Worker ke Telegram memakai `setWebhook` dan secret yang sama.
6. Tautkan chat Telegram di Pengaturan aplikasi.

Bot menerima chat pribadi dengan bahasa sehari-hari tanpa garis miring. Setiap perubahan data ditampilkan sebagai ringkasan terlebih dahulu; balas `ya` untuk menyimpan atau `tidak` untuk membatalkan. Konfirmasi berlaku 10 menit dan hanya satu catatan dapat menunggu per chat. Pesan yang tidak dikenali atau hanya pertanyaan tidak mengubah data. `bantuan` menampilkan petunjuk; perintah `/start`, `/help`, dan `/unlink` tetap tersedia.

Contoh pesan yang didukung:

- Tanggal di awal: `12/12/26 makan siang 20k` mencatat transaksi pada 12 Desember 2026; `12/12/26 anggaran makanan 20k` mengatur anggaran Makanan untuk Desember 2026. Tanpa tanggal, transaksi memakai tanggal hari ini dan anggaran memakai bulan ini. Format yang diterima: `DD/MM/YY`, `DD/MM/YYYY`, atau `YYYY-MM-DD`; tahun dua digit dianggap 20xx. Bot menampilkan tanggal/bulan untuk dikonfirmasi sebelum menyimpan.
- Transaksi otomatis memakai akun default yang dipilih saat menautkan Telegram: `makan siang 45 ribu`, `bensin 100.000`, `gaji 7,5 juta`.
- Anggaran bulan berjalan: `anggaran makanan 10000`; hapus: `hapus anggaran makanan`; lihat: `daftar anggaran`.
- Kategori transaksi dan anggaran mengikuti daftar **Pengaturan → Kategori setiap menu**. Jika keluarga menambah kategori pengeluaran `Kopi`, bot mengenali kata `kopi` pada transaksi dan `anggaran Kopi 300000`.
- Akun: `daftar akun`, `saldo BNI`, `akun tambah Bank Jago jenis bank saldo awal 500000`, `saldo awal BNI 1000000`.
- Transfer: `transfer dari BNI ke GoPay 100000`.
- Portofolio investasi: `investasi beli BBCA 100000 dari BNI` (akun sumber boleh dihilangkan untuk memakai akun default), `investasi sesuaikan BBCA 1200000`, `daftar investasi`. Pembelian membuat transaksi pengeluaran kategori Investasi; penyesuaian hanya menambah catatan nilai portofolio.
- Piutang/utang: `piutang tambah Budi 2000`, `piutang tambah Budi 20000 kategori Keluarga jatuh tempo 2026-12-20`, `utang tambah Budi 20000 besok`, `daftar piutang`, `daftar utang`, `piutang bayar Budi`, `utang bayar Budi 20000`.
- Tanggal jatuh tempo boleh kosong. Jika disertakan, bot mengenali `YYYY-MM-DD`, `DD/MM/YYYY`, `hari ini`, `besok`, `lusa`, `3 hari lagi`, dan tanggal seperti `20 Desember`. Jika tahun tidak ditulis, tanggal yang sudah lewat dianggap tahun berikutnya. Tanggal pencatatan dibuat otomatis mengikuti tanggal Asia/Jakarta saat konfirmasi.
- Persediaan: `stok tambah Beras kategori Sembako jumlah 5 harga beli 70000 harga jual 85000`, `stok kurang Beras jumlah 2`, `daftar stok`.
- Target tabungan: `target tambah Liburan 5000000 kategori Jalan-jalan tenggat 20 Desember`, `setoran Liburan 50000`, `daftar target`.
- Akun baru dapat memakai jenis akun keluarga, misalnya `akun tambah Bank Digital jenis Bank Digital saldo awal 500000`.

Pelunasan piutang dicatat sebagai pemasukan dan pembayaran utang sebagai pengeluaran ke akun default Telegram. Setoran target dicatat sebagai pengeluaran kategori Tabungan dari akun default. Anggaran disimpan terpisah untuk setiap bulan; pilih bulan di halaman Anggaran untuk melihat periode lain. Anggaran lama yang sebelumnya belum memiliki periode dipindahkan ke bulan berjalan saat data dibuka setelah pembaruan. Untuk transaksi pemasukan/pengeluaran, kategori diperkirakan dari kata di pesan; jika tidak dikenali, kategori menjadi Lainnya. Tinjau ringkasan sebelum menjawab `ya`.

Kategori dikelola di Pengaturan aplikasi dan ikut tersimpan pada data keluarga Firebase. Worker membaca daftar tersebut saat memproses pesan. Setelah mengganti isi Worker atau Firestore Rules, terbitkan ulang keduanya. Pastikan aturan yang dipasang mencakup koleksi `telegramPending` dari file `firestore.rules`.

Cloudflare Workers Free memiliki batas pemakaian; jika batas terlampaui, Worker menolak permintaan sampai kuota tersedia lagi. Firebase Spark juga membatasi kuota Firestore. Jangan upgrade ke Workers Paid atau Firebase Blaze jika ingin tetap tanpa billing.

## 1 akun = 1 chat, terkunci ke pemiliknya

Setiap chat Telegram terikat ke akun aplikasi yang membuat kode tautan, dan akun itu harus sudah menekan **Ini saya** di Pengaturan → Pasangan & identitas. Akibatnya:

- Semua transaksi dari chat otomatis dicatat atas nama pemilik chat; ringkasan konfirmasi menampilkan `[Nama]`.
- Menulis id atau nama sendiri di awal pesan boleh (`id 1 makan siang 20k`, `Budi bensin 50k`, `12/12/26 id 1 kopi 15k`). Menulis id/nama pasangan atau `bersama` ditolak.
- Akun Kas & Bank milik pasangan tidak bisa dipakai (akun tanpa pemilik tetap boleh). Akun baru dari bot otomatis milik pemilik chat.
- Satu akun hanya boleh punya satu chat. Menautkan chat kedua ditolak sampai chat lama dilepas dengan `/unlink`.
- Anggaran, stok, utang/piutang, dan target bersifat bersama sehingga tidak dikunci per orang.

Pasangan menautkan chat miliknya sendiri dari akunnya sendiri. Setelah mengganti `telegram-worker.js`, salin ulang ke editor Cloudflare Worker lalu **Save and deploy**. Firestore Rules tidak perlu diubah.

## Pasang sebagai aplikasi Windows (PWA)

Buka alamat web aplikasi di Edge atau Chrome (harus HTTPS), lalu klik tombol **Pasang aplikasi** di pojok kanan bawah, atau ikon pasang di address bar / menu ⋯ → Apps → Install. Ikon aplikasi memakai ikon biru yang sama. Setelah memperbarui, muat ulang dengan Ctrl+F5 agar service worker v9 aktif.
