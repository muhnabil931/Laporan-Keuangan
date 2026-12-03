// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyA7dHLS-_yZ0hOPFlvY7U963JwFoLEbnIc",
  authDomain: "laporan-keuangan-68a2e.firebaseapp.com",
  projectId: "laporan-keuangan-68a2e",
  storageBucket: "laporan-keuangan-68a2e.firebasestorage.app",
  messagingSenderId: "271394763381",
  appId: "1:271394763381:web:f51285d2c93ecdf1d6be3c",
  measurementId: "G-2LR2DTRZF1"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
