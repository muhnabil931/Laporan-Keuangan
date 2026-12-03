// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDHj-T05ARgJVy0VT6LYAVP4USu-Q-mM-M",
  authDomain: "laporan-keuangan-715c5.firebaseapp.com",
  projectId: "laporan-keuangan-715c5",
  storageBucket: "laporan-keuangan-715c5.firebasestorage.app",
  messagingSenderId: "812585138885",
  appId: "1:812585138885:web:bf4ee9212ad8b4b32f0eac",
  measurementId: "G-TGXQEKXX7Y"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
