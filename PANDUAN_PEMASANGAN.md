# Panduan Pemasangan Gratis

Panduan ini memasang aplikasi keluarga di GitHub Pages, menyimpan data bersama di Firebase Spark/Cloud Firestore, dan menerima input transaksi Telegram melalui Cloudflare Worker Free. Ikuti langkah berurutan. Semua layanan dipilih pada paket gratis; tidak perlu mengaktifkan akun penagihan.

## Bagian A — Siapkan file dan repositori

### 1. Siapkan berkas aplikasi

Unggah **isi folder `outputs`** ke root repositori GitHub. Jangan mengunggah folder `outputs` sebagai subfolder. Pastikan `index.html`, `firebase.json`, dan `firestore.rules` ada langsung di root, dan `telegram-worker.js` juga ada di root. Saat memperbarui situs yang sudah dikonfigurasi, pertahankan `firebase-config.js` milik Anda; arsip contoh berisi placeholder dan tidak boleh menimpa konfigurasi proyek aktif.

Berkas yang dipakai:

- Aplikasi: `index.html`, `manifest.json`, `sw.js`, dan file ikon SVG.
- Sinkronisasi Firebase: `firebase-config.js`, `firebase-sync.js`, `firestore.rules`, `firebase.json`.
- Bot Telegram: `telegram-ui.js`, `telegram-worker.js`.
- Panduan: file `.md`.

Tidak ada folder Cloud Functions yang diperlukan. Jangan masukkan token bot atau kata sandi ke repositori.

### 2. Buat situs GitHub Pages

1. Buat repositori GitHub publik dengan akun GitHub Free.
2. Unggah semua berkas di atas ke root repositori, lalu commit.
3. Buka repositori → **Settings → Pages**.
4. Pada **Build and deployment**, pilih **Deploy from a branch**.
5. Pilih branch `main` (atau branch yang berisi file) dan folder `/ (root)`, lalu simpan.
6. Tunggu GitHub menerbitkan situs. URL biasanya `https://USERNAME.github.io/NAMA-REPO/`.

Pastikan alamat situs memakai HTTPS. Untuk GitHub Pages gratis, gunakan repositori publik; seluruh berkas aplikasi dan konfigurasi Web Firebase di dalamnya akan terlihat publik.

## Bagian B — Siapkan Firebase Spark

### 3. Buat proyek Firebase tanpa menautkan penagihan

1. Buka [Firebase Console](https://console.firebase.google.com/) dan buat proyek baru.
2. Pilih paket **Spark**. Jangan tambahkan akun penagihan atau meng-upgrade ke Blaze.
3. Tambahkan **Web App** dari halaman proyek (ikon `</>`), beri nama, lalu daftarkan.
4. Simpan `apiKey`, `authDomain`, `projectId`, dan `appId` yang ditampilkan.

Firebase Spark menyediakan kuota tanpa biaya untuk Firestore dan Authentication. Untuk Firestore Standard, kuota gratis mencakup 1 GiB data tersimpan, 50.000 pembacaan per hari, 20.000 penulisan per hari, 20.000 penghapusan per hari, dan 10 GiB transfer keluar per bulan. Bila kuota gratis habis, layanan dapat berhenti sampai kuota tersedia lagi; paket Spark tidak menagih pemakaian di atas kuota. [Paket Spark](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) · [Kuota Firestore](https://firebase.google.com/docs/firestore/pricing)

### 4. Aktifkan akun email dan kata sandi

1. Buka **Authentication → Get started** bila diminta.
2. Buka **Sign-in method** atau **Providers**.
3. Aktifkan **Email/Password**, lalu simpan.
4. Pada **Authentication → Settings → Authorized domains**, tambahkan domain situs Anda. Untuk `https://USERNAME.github.io/NAMA-REPO/`, masukkan `USERNAME.github.io` saja (tanpa protokol, garis miring, atau nama repo).

### 5. Buat database Firestore

1. Buka **Firestore Database → Create database**.
2. Pilih **Production mode**.
3. Pilih lokasi `asia-southeast2` (Jakarta) agar dekat dengan pengguna di Indonesia.
4. Konfirmasi pembuatan database.

Lokasi Firestore tidak dapat diganti setelah database dibuat, jadi periksa pilihan sebelum mengonfirmasi. [Daftar lokasi Firestore](https://firebase.google.com/docs/firestore/locations)

### 6. Isi konfigurasi Web Firebase

Edit `firebase-config.js` di root repositori. Ganti nilai placeholder dengan nilai Web App yang disalin di langkah 3, kemudian isi username bot Telegram setelah langkah 8:

```js
window.FIREBASE_CONFIG = {
  apiKey: "API_KEY_DARI_FIREBASE",
  authDomain: "PROJECT_ID.firebaseapp.com",
  projectId: "PROJECT_ID",
  appId: "APP_ID_DARI_FIREBASE"
};
window.TELEGRAM_BOT_USERNAME = "USERNAME_BOT_TANPA_AT";
```

Commit dan tunggu GitHub Pages menerbitkan ulang. Konfigurasi Web Firebase memang digunakan di browser. Jangan menaruh service account key, token Telegram, atau kata sandi akun bot di file ini.

### 7. Terbitkan aturan Firestore

1. Firebase Console → **Firestore Database → Rules**.
2. Ganti isi editor dengan seluruh isi file `firestore.rules` di repositori.
3. Tekan **Publish**.

Aturan tersebut mengizinkan anggota keluarga yang masuk membaca/menulis data keluarga, serta Worker mengakses catatan Telegram dan konfirmasi sementara (`telegramPending`) dengan akun Firebase khusus. Jangan mengganti aturan dengan akses terbuka seperti `allow read, write: if true`.

## Bagian C — Hubungkan Anda dan pasangan

### 8. Buat ruang keluarga

1. Buka situs GitHub Pages dan masuk ke **Pengaturan → Sinkronisasi semua perangkat**.
2. Buat akun Firebase dengan email Anda dan kata sandi minimal 6 karakter.
3. Tekan **Buat keluarga baru**.
4. Tekan **Undang pasangan** dan bagikan kode undangan kepada pasangan secara pribadi.

### 9. Pasangan bergabung

1. Pasangan membuka situs yang sama di perangkatnya.
2. Pasangan membuat akun Firebase sendiri.
3. Masukkan kode undangan, lalu tekan **Gabung**.
4. Tunggu data keluarga selesai dimuat.

## Bagian D — Siapkan Telegram tanpa Cloud Functions

Telegram tetap membutuhkan endpoint publik untuk menerima webhook. Di sini endpoint dijalankan oleh **Cloudflare Workers Free**, bukan Firebase Cloud Functions. Paket Free memiliki batas permintaan dan CPU; permintaan yang melampaui batas ditolak sampai kuota tersedia lagi, bukan otomatis menjadi tagihan. Batas Worker Free yang tercantum saat panduan ini dibuat adalah 100.000 permintaan per hari dan 10 ms CPU per permintaan. [Batas Workers](https://developers.cloudflare.com/workers/platform/limits/)

### 10. Buat bot Telegram

1. Di Telegram, buka **@BotFather**.
2. Kirim `/newbot`, ikuti instruksinya, lalu simpan token yang diberikan.
3. Salin username bot tanpa tanda `@` ke `window.TELEGRAM_BOT_USERNAME` di `firebase-config.js`.
4. Commit perubahan dan tunggu GitHub Pages memperbarui situs.

Token BotFather bersifat rahasia. Jangan mengirimkannya ke chat ini, menaruhnya di GitHub, atau menempelkannya ke `telegram-worker.js`.

### 11. Buat akun Firebase khusus untuk Worker

Worker memakai Firebase Authentication REST API dan Firestore REST API, bukan Admin SDK atau Cloud Functions. Buat akun terpisah agar kata sandi akun pribadi Anda tidak disimpan di Cloudflare.

1. Di aplikasi, sebagai pemilik keluarga, tekan **Undang pasangan** untuk membuat kode undangan baru.
2. Buka URL aplikasi di jendela privat/incognito atau browser kedua.
3. Buat akun Firebase khusus untuk bot, menggunakan email yang Anda miliki dan kata sandi kuat yang berbeda dari akun pribadi.
4. Masukkan kode undangan keluarga dan tekan **Gabung**.
5. Simpan email dan kata sandi akun khusus ini; nanti masukkan sebagai Cloudflare Worker secrets.

Akun khusus ini menjadi anggota ketiga di ruang keluarga (Anda, pasangan, dan akun bot). Keanggotaannya diperlukan agar aturan Firestore mengizinkan bot menyimpan transaksi. Jangan gunakan akun pribadi sebagai kredensial Worker.

### 12. Buat Cloudflare Worker gratis

1. Buat akun Cloudflare Free di [Cloudflare Dashboard](https://dash.cloudflare.com/). Pilih paket **Free**; jangan pilih **Workers Paid** dan jangan menambahkan metode pembayaran.
2. Buka **Workers & Pages → Create → Worker** (atau pilihan mulai dari template Hello World).
3. Beri nama, misalnya `laporan-keuangan-telegram`, lalu deploy template awal.
4. Buka editor Worker, ganti seluruh kode contoh dengan isi file `telegram-worker.js` dari repositori, lalu **Save and deploy**.
5. Salin alamat Worker `https://NAMA-AKUN.NAMA-WORKER.workers.dev/` yang diberikan Cloudflare.

### 13. Isi variabel dan secrets Worker

Di Cloudflare, buka Worker → **Settings → Variables and Secrets** (nama tab dapat tampil sebagai **Bindings**). Tambahkan dua **Text variables**:

- `FIREBASE_PROJECT_ID` — nilai `projectId` dari konfigurasi Firebase.
- `FIREBASE_API_KEY` — nilai `apiKey` dari konfigurasi Firebase.

Tambahkan empat **Secrets** terenkripsi:

- `FIREBASE_BOT_EMAIL` — email akun khusus Worker dari langkah 11.
- `FIREBASE_BOT_PASSWORD` — kata sandi akun khusus Worker.
- `TELEGRAM_BOT_TOKEN` — token dari BotFather.
- `TELEGRAM_WEBHOOK_SECRET` — teks acak untuk memverifikasi asal webhook.

Untuk membuat secret acak di PowerShell:

```powershell
$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$secret = ([BitConverter]::ToString($bytes) -replace '-', '').ToLower()
$rng.Dispose()
Write-Host $secret
```

PowerShell menampilkan kode acak 64 karakter. Salin kode itu ke Cloudflare sebagai `TELEGRAM_WEBHOOK_SECRET`. Biarkan jendela PowerShell terbuka agar nilai `$secret` yang sama bisa dipakai untuk memasang webhook di langkah 14. Setelah menambahkan atau mengubah binding, tekan **Save and deploy** lagi. Jangan menyimpan secret ke source code atau repositori.

### 14. Daftarkan webhook Telegram

Di jendela PowerShell tempat `$secret` dibuat, jalankan perintah berikut. Ganti URL dengan alamat Worker Anda:

```powershell
$botToken = Read-Host 'Token bot Telegram'
$body = @{ url = 'https://NAMA-AKUN.NAMA-WORKER.workers.dev/'; secret_token = $secret } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$botToken/setWebhook" -ContentType 'application/json' -Body $body
Remove-Variable botToken
```

Respons sukses dari Telegram biasanya menampilkan `"ok": true`. Token dimasukkan lewat prompt, bukan ditulis langsung di perintah.

### 15. Tautkan chat pribadi Telegram

1. Kembali ke situs dan masuk menggunakan akun pribadi Anda atau pasangan.
2. Buka **Pengaturan → Input transaksi lewat Telegram**.
3. Pilih akun Kas & Bank untuk transaksi, lalu tekan **Hubungkan Telegram**.
4. Kirim `/link KODE` ke bot lewat chat pribadi, atau gunakan tautan **Buka bot Telegram**.
5. Bot membalas bahwa chat sudah terhubung. Kode hanya berlaku 10 menit dan satu kali pakai.

### 16. Coba input transaksi

Kirim contoh berikut ke bot:

```text
makan siang 45 ribu
bensin 100.000
gaji 7,5 juta
```

Setelah tertaut, kirim chat biasa tanpa `/`, misalnya `12/12/26 makan siang 20k` atau `12/12/26 anggaran makanan 20k`. Tanggal awal menentukan tanggal transaksi atau bulan anggaran. Format tanggal: `DD/MM/YY`, `DD/MM/YYYY`, atau `YYYY-MM-DD`; tanpa tanggal, bot memakai tanggal/bulan saat ini. Worker membalas ringkasan dan menunggu jawaban `ya` atau `tidak` sebelum mengubah data. Kategori dapat dikelola di **Pengaturan → Kategori setiap menu** dan akan ikut tersinkron untuk keluarga serta dibaca oleh Worker Telegram. Gunakan `bantuan` untuk contoh fitur, atau `/unlink` untuk memutuskan chat. Jika Worker diperbarui, deploy ulang isinya; jika Firestore Rules diperbarui, terbitkan ulang aturan dari file repositori.

## Jika sebelumnya sudah mencoba panduan berbayar

Jika Anda pernah men-deploy Firebase Cloud Function dari panduan lama, hapus function `telegramWebhook` di Firebase Console → **Functions** terlebih dahulu. Setelah itu, jika proyek sudah di-upgrade ke Blaze dan Anda ingin memastikan tidak ada billing, ubah kembali ke Spark dan lepaskan akun Cloud Billing dari Google Cloud Console. Telegram Worker yang baru tetap berjalan di Cloudflare Free; Firebase Authentication dan Firestore keluarga tetap di Spark.

## Jika ada masalah

- **Bot diam saat dites**: kirim `/help` ke chat pribadi bot terlebih dahulu. Jika tidak ada balasan, jalankan perintah `getWebhookInfo` berikut untuk melihat apakah Telegram menunjuk ke alamat Worker dan apakah ada `last_error_message`:

  ```powershell
  $botToken = Read-Host 'Token bot Telegram'
  $info = Invoke-RestMethod -Uri "https://api.telegram.org/bot$botToken/getWebhookInfo"
  $info.result | Select-Object url, pending_update_count, last_error_message
  Remove-Variable botToken
  ```

  Jika `url` kosong atau berbeda, daftarkan ulang webhook pada langkah 14. Jika URL benar tetapi masih diam, buka Cloudflare → Worker → **Logs** dan kirim `/help` sekali lagi. Tanpa log baru, periksa webhook/secret; bila log muncul, periksa pesan kesalahan dan konfigurasi Worker.
- **Input transaksi tidak tersimpan**: tautkan chat dahulu lewat aplikasi dengan `/link KODE`; setelah bot mengonfirmasi tautan, baru kirim pesan transaksi. Periksa juga akun bot khusus masih menjadi anggota keluarga.
- **“Firebase belum dikonfigurasi”**: periksa placeholder `firebase-config.js`, commit, dan tunggu GitHub Pages menerbitkan ulang.
- **`auth/unauthorized-domain`**: tambahkan `USERNAME.github.io` ke Authorized domains.
- **“Missing or insufficient permissions”**: pastikan rules terbaru sudah di-Publish dan akun Worker sudah bergabung ke keluarga.
- **Telegram tidak merespons**: periksa Worker sudah di-deploy, keempat secrets dan dua variables benar, serta webhook memakai secret dan URL Worker yang sama.
- **Worker tidak bisa login Firebase**: periksa email/kata sandi akun khusus, API key dan project ID; pastikan akun khusus masih menjadi anggota keluarga.
- **Kode tautan ditolak**: buat kode baru dari Pengaturan; kode berlaku 10 menit.
- **Situs masih versi lama**: muat ulang dengan `Ctrl+Shift+R`, lalu buka kembali.

## Batas dan biaya

Gunakan Firebase **Spark**, Cloudflare **Workers Free**, dan GitHub Free dengan repositori publik. Jangan menambahkan billing account atau mengaktifkan produk berbayar. Pada Spark, Firestore akan berhenti melayani saat kuota paket habis sampai kuota pulih atau periode berikutnya; Cloudflare Worker Free menolak permintaan setelah batas hariannya tercapai. Keduanya tidak mengubah kelebihan pemakaian menjadi tagihan otomatis pada paket gratis.

Data akun/transaksi saat ini disimpan di satu dokumen Firestore. Jika offline, perubahan lokal yang belum terkirim disimpan bersama penanda sinkronisasi dan dicoba lagi saat koneksi kembali. Tunggu status **Tersinkron** sebelum keluar dari akun atau menghapus data situs/browser; unduh cadangan jika ada masalah koneksi. Dokumen memiliki batas ukuran 1 MiB; untuk riwayat sangat besar, penyimpanan perlu dipisah menjadi beberapa dokumen. Jika dua perangkat mengubah item yang sama bersamaan, perubahan terakhir yang tersimpan berlaku.
