# Panduan Pemasangan Laporan Keuangan

Panduan ini memasang aplikasi ke GitHub Pages, mengaktifkan sinkronisasi Firebase untuk dua akun keluarga, lalu menghubungkan Telegram untuk input transaksi. Ikuti urutan dari atas ke bawah.

## 1. Siapkan semua file aplikasi

Ambil seluruh isi folder `outputs`. Unggah **isi foldernya** ke root repositori GitHub Anda, jangan mengunggah folder `outputs` sebagai subfolder. `index.html`, `firebase.json`, dan `firestore.rules` harus berada langsung di root repositori. Folder `functions` juga harus ikut di root.

File utama yang harus ikut:

- `index.html`, `manifest.json`, `sw.js`
- `firebase-config.js`, `firebase-sync.js`, `telegram-ui.js`
- `firestore.rules`, `firebase.json`
- `icon.svg`, `icon-192.svg`, `icon-512.svg`, `icon-maskable-512.svg`
- folder `functions` beserta `index.js` dan `package.json`

File `.md` adalah panduan dan boleh ikut di repositori. Jangan buat atau unggah file yang berisi token BotFather.

## 2. Buat proyek Firebase

1. Buka [Firebase Console](https://console.firebase.google.com/) dan buat proyek baru, atau pilih proyek yang sudah ada.
2. Di halaman proyek, pilih **Add app → Web** (ikon `</>`), beri nama aplikasi, lalu daftarkan Web App.
3. Salin konfigurasi yang ditampilkan. Simpan `apiKey`, `authDomain`, `projectId`, dan `appId`; nilai ini akan dipasang di langkah 6.
4. Catat `projectId`. Anda akan menggunakannya saat menjalankan Firebase CLI.

## 3. Aktifkan login email dan kata sandi

1. Di Firebase Console, buka **Authentication → Get started** bila diminta.
2. Buka **Sign-in method** atau **Providers**.
3. Aktifkan **Email/Password**, lalu simpan.
4. Buka pengaturan Authentication dan tambahkan domain GitHub Pages ke **Authorized domains**. Untuk URL `https://USERNAME.github.io/NAMA-REPO/`, domain yang ditambahkan adalah `USERNAME.github.io` (tanpa `https://`, garis miring, atau nama repo). Jika memakai domain sendiri, tambahkan domain sendiri juga.

Authentication email/kata sandi perlu diaktifkan sebagai provider sebelum aplikasi dapat membuat akun. [Dokumentasi Firebase Authentication](https://firebase.google.com/docs/auth/web/password-auth)

## 4. Buat Cloud Firestore

1. Buka **Firestore Database → Create database**.
2. Pilih **Production mode** bila ditawarkan. Aturan aplikasi akan dipasang dari file `firestore.rules` pada langkah 10.
3. Pilih lokasi database. Untuk Indonesia, `asia-southeast2` adalah Jakarta dan cocok dengan lokasi Cloud Function yang disiapkan.
4. Konfirmasi pembuatan database.

Pilih lokasinya dengan teliti: lokasi default Firestore tidak dapat diubah setelah database dibuat. [Daftar lokasi Firestore](https://firebase.google.com/docs/firestore/locations)

## 5. Aktifkan penagihan untuk Cloud Functions

Telegram perlu endpoint HTTPS yang menerima webhook. Endpoint tersebut berjalan sebagai Firebase Cloud Function.

1. Di Firebase Console, buka **Usage and billing** dan hubungkan akun penagihan untuk mengaktifkan paket **Blaze**.
2. Di Google Cloud Console, buat **Budget alert** agar mendapat pemberitahuan ketika biaya mendekati jumlah yang Anda tentukan.

Firebase mensyaratkan paket Blaze untuk men-deploy Cloud Functions. Ada kuota gratis, namun pemakaian di atas kuota dan layanan terkait dapat dikenai biaya. Budget alert memberi pemberitahuan, tetapi bukan batas otomatis pengeluaran. [Cloud Functions: biaya dan persyaratan](https://firebase.google.com/docs/functions/faq-and-troubleshooting)

## 6. Isi konfigurasi publik aplikasi

Buka `firebase-config.js` di root repositori dan ganti nilai placeholder:

```js
window.FIREBASE_CONFIG = {
  apiKey: "API_KEY_DARI_FIREBASE",
  authDomain: "PROJECT_ID.firebaseapp.com",
  projectId: "PROJECT_ID",
  appId: "APP_ID_DARI_FIREBASE"
};
window.TELEGRAM_BOT_USERNAME = "USERNAME_BOT_TANPA_AT";
```

Gunakan nilai persis dari **Firebase Console → Project settings → Your apps → Web app → Config**. `TELEGRAM_BOT_USERNAME` diisi nanti setelah membuat bot. Konfigurasi Web Firebase boleh berada di aplikasi browser; **token BotFather dan service account key tidak boleh dimasukkan ke file ini**.

## 7. Terbitkan aplikasi di GitHub Pages

1. Buat repositori GitHub, atau buka repositori yang akan dipakai.
2. Unggah isi `outputs` ke root repositori dan commit perubahan. Pastikan `index.html` tidak berada di dalam subfolder.
3. Di repositori GitHub, buka **Settings → Pages**.
4. Di **Build and deployment**, pilih **Deploy from a branch**.
5. Pilih branch yang berisi file (umumnya `main`) dan folder `/ (root)`, lalu **Save**.
6. Tunggu hingga GitHub Pages menerbitkan situs. Buka URL yang muncul di bagian Pages; bentuk umumnya `https://USERNAME.github.io/NAMA-REPO/`.
7. Pastikan situs terbuka dengan HTTPS. PWA, login Firebase, dan webhook bekerja melalui URL yang diterbitkan ini.

## 8. Siapkan komputer untuk Firebase CLI

Pasang Node.js 20 dan Git. Lalu buka PowerShell di folder root repositori (folder yang berisi `firebase.json`) dan jalankan:

```powershell
npm install -g firebase-tools
firebase login
firebase use --add
```

Pada `firebase use --add`, pilih proyek Firebase yang sama dengan `projectId` di `firebase-config.js`. Jika Anda tidak membuat alias, perintah berikut tetap dapat memakai `--project PROJECT_ID`.

Pasang dependensi Cloud Function:

```powershell
npm install --prefix functions
```

Perintah ini juga membuat `functions/package-lock.json`; sertakan file tersebut dalam commit agar versi dependensi terkunci.

## 9. Buat bot Telegram dan simpan rahasianya

1. Di Telegram, buka chat dengan **@BotFather**.
2. Kirim `/newbot`, ikuti instruksi nama bot, lalu simpan username dan token yang diberikan.
3. Isi username bot tanpa `@` pada `window.TELEGRAM_BOT_USERNAME` di `firebase-config.js`, lalu commit dan tunggu GitHub Pages memperbarui situs.
4. Di PowerShell, dari root repositori, simpan token bot langsung ke Firebase Secret Manager:

   ```powershell
   firebase functions:secrets:set TELEGRAM_BOT_TOKEN --project PROJECT_ID
   ```

   Saat diminta, tempel token BotFather. CLI mengirim nilai itu sebagai secret; jangan menaruhnya di source code atau chat.

5. Buat secret acak untuk memeriksa bahwa webhook memang berasal dari Telegram:

   ```powershell
   $bytes = New-Object byte[] 32
   $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
   $rng.GetBytes($bytes)
   $secret = ([BitConverter]::ToString($bytes) -replace '-', '').ToLower()
   $rng.Dispose()
   firebase functions:secrets:set TELEGRAM_WEBHOOK_SECRET --project PROJECT_ID
   ```

   Saat CLI meminta nilainya, tempel isi `$secret`. Biarkan jendela PowerShell ini tetap terbuka karena nilai yang sama diperlukan pada langkah 11. Firebase mengikat secret hanya ke function yang membutuhkannya. [Dokumentasi secret Cloud Functions](https://firebase.google.com/docs/functions/config-env)

## 10. Terbitkan aturan Firestore dan webhook

Di PowerShell pada root repositori, jalankan:

```powershell
firebase deploy --project PROJECT_ID --only firestore:rules,functions
```

Ganti `PROJECT_ID` dengan ID proyek Firebase. Tunggu deploy selesai. Catat URL HTTPS function bernama `telegramWebhook` dari output CLI. Lokasinya `asia-southeast2`; URL tersebut juga terlihat di Firebase Console pada halaman Functions.

Aturan `firestore.rules` membatasi akses data keluarga bagi anggota yang sudah masuk. Jangan menggantinya dengan aturan terbuka seperti `allow read, write: if true`.

## 11. Daftarkan webhook Telegram

Di jendela PowerShell yang sama, jalankan perintah berikut. Ganti `FUNCTION_URL` dengan URL dari langkah sebelumnya:

```powershell
$botToken = Read-Host 'Token bot Telegram'
$body = @{ url = 'FUNCTION_URL'; secret_token = $secret } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$botToken/setWebhook" -ContentType 'application/json' -Body $body
Remove-Variable botToken
```

Respons berhasil dari Telegram biasanya memuat `"ok": true`. Pastikan `secret_token` memakai nilai yang sama dengan secret `TELEGRAM_WEBHOOK_SECRET`. Perintah meminta token melalui prompt PowerShell; jangan menulis token langsung di perintah yang tersimpan dalam riwayat.

## 12. Buat akun Anda dan ruang keluarga

1. Buka situs GitHub Pages, lalu **Pengaturan → Sinkronisasi semua perangkat**.
2. Buat akun Firebase menggunakan email Anda dan kata sandi minimal 6 karakter.
3. Pilih **Buat keluarga baru**. Data lokal pada perangkat yang digunakan saat membuat keluarga akan disalin menjadi data keluarga bersama.
4. Tekan **Undang pasangan** dan kirim kode undangan secara pribadi.

## 13. Hubungkan akun pasangan

1. Pasangan membuka URL GitHub Pages yang sama di perangkatnya.
2. Di **Pengaturan → Sinkronisasi semua perangkat**, pasangan membuat akun Firebase tersendiri.
3. Masukkan kode undangan Anda, lalu tekan **Gabung**.
4. Tunggu status sinkronisasi. Data keluarga akan dimuat ke perangkat pasangan.

## 14. Hubungkan chat Telegram

1. Saat sudah masuk dan tersambung ke keluarga, buka **Pengaturan → Input transaksi lewat Telegram**.
2. Pilih akun yang akan dipakai sebagai sumber/tujuan transaksi Telegram.
3. Tekan **Hubungkan Telegram**.
4. Kirim `/link KODE` ke bot melalui chat pribadi, atau buka tautan **Buka bot Telegram** yang disediakan.
5. Bot membalas bahwa chat berhasil ditautkan. Kode hanya berlaku 10 menit dan sekali pakai.

## 15. Coba input transaksi

Kirim salah satu pesan berikut ke chat pribadi bot:

```text
makan siang 45 ribu
bensin 100.000
gaji 7,5 juta
```

Bot membalas jenis, kategori, nominal, dan akun transaksi. Catatan baru akan muncul di halaman Transaksi setelah sinkronisasi Firestore. Kata seperti `gaji`, `bonus`, `usaha`, atau `pemasukan` akan dianggap pemasukan. Pesan lainnya dianggap pengeluaran. Transfer antar akun belum didukung dari Telegram. Perintah `/help` menampilkan contoh, dan `/unlink` memutuskan tautan chat.

## Jika ada masalah

- **“Firebase belum dikonfigurasi”**: periksa placeholder di `firebase-config.js`, commit, dan tunggu GitHub Pages selesai menerbitkan ulang.
- **`auth/unauthorized-domain`**: tambahkan host GitHub Pages Anda (contoh `USERNAME.github.io`) ke Authorized domains.
- **“Missing or insufficient permissions”**: pastikan `firestore.rules` sudah diterbitkan dan kedua akun sudah menjadi anggota keluarga.
- **Bot tidak merespons**: pastikan Functions berhasil di-deploy, URL webhook benar, `TELEGRAM_WEBHOOK_SECRET` sama dengan nilai `secret_token`, dan token BotFather benar.
- **Kode tautan ditolak**: buat kode baru dari Pengaturan; kode hanya berlaku 10 menit dan satu kali pakai.
- **Situs masih menampilkan versi lama**: muat ulang dengan `Ctrl+Shift+R`, lalu buka kembali halaman.

## Catatan pemakaian

Data transaksi keluarga saat ini berada di satu dokumen Firestore agar aplikasi satu-file dapat menyinkronkan beberapa jenis catatan. Perubahan pada item berbeda digabungkan; jika dua perangkat mengubah item yang sama, perubahan terakhir berlaku. Dokumen Firestore memiliki batas ukuran 1 MiB, jadi riwayat yang sangat besar perlu dimigrasikan ke struktur beberapa dokumen.
