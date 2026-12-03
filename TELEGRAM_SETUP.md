# Mengaktifkan input transaksi lewat Telegram

Konektor menerima pesan di chat pribadi bot. Contoh: `makan siang 45 ribu`, `bensin 100.000`, atau `gaji 7,5 juta`. Pilih akun sumber di Pengaturan sebelum membuat kode tautan. Pesan dengan kata seperti gaji/bonus/usaha dicatat sebagai pemasukan; pesan lain menjadi pengeluaran. Transfer antar akun belum didukung lewat Telegram.

## Siapkan bot dan Firebase

1. Di Telegram, hubungi **@BotFather**, buat bot dengan `/newbot`, lalu simpan token bot. Isi username tanpa `@` pada `window.TELEGRAM_BOT_USERNAME` di `firebase-config.js`.
2. Pastikan konfigurasi Web Firebase di `firebase-config.js` sudah diisi, Authentication Email/Password aktif, dan Firestore tersedia.
3. Cloud Functions memerlukan paket Firebase **Blaze** dengan akun penagihan tertaut. Fungsi memiliki kuota gratis, tetapi layanan terkait dan pemakaian di atas kuota dapat dikenai biaya. Atur budget alert pada Google Cloud sebelum deploy.
4. Pasang Node.js 20 dan Firebase CLI, lalu jalankan `npm install -g firebase-tools` dan `firebase login`.
5. Dari folder `outputs`, pilih proyek: `firebase use --add` (atau tambahkan `--project PROJECT_ID` pada perintah deploy).
6. Jalankan `firebase functions:secrets:set TELEGRAM_BOT_TOKEN --project PROJECT_ID`, lalu tempel token BotFather saat CLI meminta. Buat secret webhook acak 32 byte, misalnya di PowerShell:

   ```powershell
   $secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
   ```

   Simpan nilai yang dihasilkan dengan `firebase functions:secrets:set TELEGRAM_WEBHOOK_SECRET --project PROJECT_ID` (tempel nilai `$secret` saat diminta). Secret yang sama dipakai pada langkah setWebhook berikutnya.

7. Terbitkan Firestore rules dan fungsi webhook:

   ```text
   firebase deploy --project PROJECT_ID --only firestore:rules,functions
   ```

8. Catat URL `telegramWebhook` yang ditampilkan setelah deploy. Daftarkan webhook Telegram dari PowerShell; masukkan token bot saat diminta dan gunakan URL fungsi serta `$secret` yang dibuat sebelumnya:

   ```powershell
   $botToken = Read-Host 'Token bot Telegram'
   $body = @{ url = 'FUNCTION_URL'; secret_token = $secret } | ConvertTo-Json
   Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$botToken/setWebhook" -ContentType 'application/json' -Body $body
   Remove-Variable botToken
   ```

## Tautkan akun Telegram

Masuk dan hubungkan keluarga di aplikasi. Di **Pengaturan → Input transaksi lewat Telegram**, pilih akun lalu buat kode. Kirim `/link KODE` ke bot (atau buka tautan bot yang ditampilkan). Kode berlaku 10 menit dan hanya dapat digunakan sekali. Setelah tertaut, kirim pesan transaksi ke chat pribadi tersebut. Gunakan `/help` untuk melihat contoh atau `/unlink` untuk memutuskan chat.

Token BotFather hanya berada di Firebase Secret Manager. Jangan menaruhnya di `firebase-config.js`, repositori, atau halaman web.
