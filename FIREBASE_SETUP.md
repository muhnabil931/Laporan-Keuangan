# Mengaktifkan sinkronisasi keluarga

## Firebase Console

1. Buat atau pilih proyek Firebase, lalu tambahkan **Web App**.
2. Di **Authentication → Sign-in method**, aktifkan **Email/Password**.
3. Di **Authentication → Settings → Authorized domains**, tambahkan domain GitHub Pages Anda (misalnya `nama-anda.github.io`).
4. Buat database **Cloud Firestore**.
5. Buka **Firestore Database → Rules**, tempel isi `firestore.rules`, lalu terbitkan.
6. Buka **Project settings → Your apps → SDK setup and configuration → Config**. Salin `apiKey`, `authDomain`, `projectId`, dan `appId` ke `firebase-config.js`.

Konfigurasi Web Firebase tersebut memang digunakan di browser. Jangan menaruh service account key atau kredensial Admin SDK di file aplikasi.

## Menghubungkan Anda dan pasangan

1. Unggah seluruh file aplikasi ke GitHub Pages dan buka situs melalui HTTPS.
2. Buka **Pengaturan → Sinkronisasi semua perangkat**, lalu buat akun dengan email dan kata sandi.
3. Pilih **Buat keluarga baru**, kemudian **Undang pasangan**. Bagikan kode undangan secara pribadi.
4. Pasangan membuka situs yang sama, membuat akun tersendiri, memasukkan kode undangan, lalu memilih **Gabung**.

Perubahan tersimpan di perangkat dan disinkronkan ke Firestore. Perubahan pada item berbeda digabungkan saat ada beberapa perangkat yang mengubah data berdekatan waktunya. Jika dua perangkat mengedit item yang sama, perubahan terakhir yang disimpan akan berlaku. Dokumen Firestore memiliki batas ukuran; untuk riwayat transaksi yang sangat besar, data perlu dipisah ke beberapa dokumen.

`firebase.json` disertakan agar aturan dapat diterbitkan dengan Firebase CLI (`firebase deploy --only firestore:rules`) dari folder ini. Anda juga dapat menyalin aturan langsung melalui Console.

Untuk menambahkan input lewat Telegram, lanjutkan dengan panduan `TELEGRAM_SETUP.md`.
