# Laporan Keuangan

Aplikasi satu halaman untuk pencatatan keuangan keluarga. Unggah seluruh isi folder ini ke root GitHub Pages, lalu buka alamat situs melalui HTTPS. PWA dan sinkronisasi Firebase memerlukan HTTPS (GitHub Pages menyediakan HTTPS).

## Sinkronisasi dua perangkat

Aplikasi menyimpan data lokal pada browser. Supaya dua perangkat melihat perubahan yang sama, siapkan Firebase Realtime Database:

1. Buat proyek Firebase, daftarkan aplikasi Web, dan aktifkan Realtime Database.
2. Aktifkan metode masuk Email/Password pada Authentication dan buat satu akun yang akan dipakai bersama oleh kedua perangkat.
3. Gunakan aturan Realtime Database yang mensyaratkan login. Untuk proyek khusus keluarga dengan satu akun bersama, aturan berikut membatasi akses ke pengguna yang login:

```json
{
  "rules": {
    ".read": "auth != null",
    ".write": "auth != null"
  }
}
```

4. Pada Pengaturan aplikasi, isi API key, auth domain, database URL, project ID, app ID, email, kata sandi, dan ID ruang yang sama di kedua perangkat. Konfigurasi selain kata sandi disimpan di perangkat; kata sandi tidak disimpan dalam data aplikasi.

Gunakan proyek Firebase privat untuk keluarga saja. Aturan di atas membolehkan setiap akun yang dibuat di proyek tersebut mengakses database proyek. Jangan aktifkan akses publik tanpa autentikasi. Data cloud berada di Firebase, bukan hanya di localStorage. Data keuangan disimpan tanpa enkripsi tambahan oleh aplikasi.

## Berkas

- `index.html` — HTML, CSS, JavaScript, dan tampilan seluruh halaman.
- `manifest.json`, ikon PNG/SVG, dan `sw.js` — instalasi PWA dan dukungan offline.

Pustaka Tailwind, Chart.js, Lucide, serta Firebase saat sinkronisasi memerlukan koneksi internet. Data lokal tetap tersimpan saat luring.

Integrasi Telegram: lihat [TELEGRAM.md](TELEGRAM.md) dan deploy `telegram-worker.js` sebagai bridge webhook. Telegram tidak dapat terhubung langsung ke situs statis GitHub Pages.


## Firebase yang sudah dikonfigurasi

`firebase-config.js` berisi konfigurasi Firebase Web yang diberikan dan dimuat otomatis oleh `index.html`. Sebelum sinkronisasi dapat digunakan:

1. Buat Realtime Database pada project Firebase. Ambil URL persis dari bagian Realtime Database di Firebase Console (URL berubah sesuai lokasi database) lalu tempelkan ke `databaseURL` di `firebase-config.js`.
2. Aktifkan Email/Password pada Firebase Authentication dan buat akun bersama. Ini langkah terpisah dari membuat aplikasi Web Firebase.
3. Unggah `firebase-config.js` bersama berkas lainnya ke GitHub Pages. Pada aplikasi, isi URL database, ID ruang, dan kredensial pengguna. Konfigurasi project lain akan terisi otomatis.
4. Pastikan aturan Realtime Database mewajibkan autentikasi; jangan gunakan aturan baca/tulis publik untuk data keuangan.



### Menghubungkan aplikasi

Setelah unggah ke GitHub Pages, buka **Pengaturan** pada aplikasi. Konfigurasi Firebase project sudah terisi otomatis. Masukkan URL yang muncul di bagian Realtime Database Firebase Console, buat/aktifkan akun Email/Password, lalu isi ID ruang, email, dan kata sandi yang sama pada kedua perangkat dan tekan **Hubungkan**. Jika tombol Hubungkan gagal, periksa pesan error yang ditampilkan dan pastikan Firebase Rules membolehkan pengguna terautentikasi.

Integrasi bot sekarang menerima catatan tanpa /catat dan mendukung akun/kategori dengan spasi. Setelah mengubah versi, deploy ulang 	elegram-worker.js dan unggah index.html/sw.js; panduan lengkap ada di TELEGRAM.md.

