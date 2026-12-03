// Isi dengan konfigurasi Web App dari Firebase Console > Project settings.
// Nilai konfigurasi Web Firebase bukan kredensial rahasia; akses data tetap
// dilindungi oleh Firebase Authentication dan firestore.rules.
window.FIREBASE_CONFIG = {
  apiKey: "GANTI_DENGAN_API_KEY",
  authDomain: "GANTI_DENGAN_PROJECT_ID.firebaseapp.com",
  projectId: "GANTI_DENGAN_PROJECT_ID",
  appId: "GANTI_DENGAN_APP_ID"
};
// Username publik bot Telegram tanpa awalan @. Token bot disimpan di Secret Manager.
window.TELEGRAM_BOT_USERNAME = "GANTI_USERNAME_BOT";
