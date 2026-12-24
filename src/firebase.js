// =============================================================
//  ONE LINE SOLUTIONS - FIREBASE CONFIGURATION
//  Replace the values below with your own Firebase project keys.
//  Get them from: https://console.firebase.google.com
//  Project Settings > General > Your apps > Web app > Config
// =============================================================

import { initializeApp } from 'firebase/app';
import { getFirestore, initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { deviceOwner, setOfflineReady, takeWipe } from './utils/offlineSession.js';
// Files go to Vercel Blob via /api/cms-upload (Firebase Storage was never enabled), so no Storage SDK here.

const firebaseConfig = {
  // ⬇️ ضع بيانات مشروعك من Firebase Console هنا ⬇️
  apiKey: "AIzaSyDPgFF3temb0pgQfSbycUj3DMkZdzcNGRs",
  authDomain: "line-c9601.firebaseapp.com",
  projectId: "line-c9601",
  storageBucket: "line-c9601.firebasestorage.app",
  messagingSenderId: "229136955798",
  appId: "1:229136955798:web:26ce9b1ce054de874905b7",
  measurementId: "G-EXT5JHJMX3"
};

// Check if Firebase is configured (not placeholder)
export const isFirebaseConfigured = () => {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
};

let app = null;
let db = null;
let auth = null;

// End-to-end tests (cypress/e2e/lead-journey.cy.js) build the site with VITE_FIREBASE_EMULATORS=true
// so it talks to local Firestore/Auth emulators. Also requires a localhost page, so a production
// build can never be pointed at the emulators by mistake.
const useEmulators = import.meta.env?.VITE_FIREBASE_EMULATORS === 'true'
  && typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);

// The CRM keeps its data and unsent changes on the device, so it opens and saves without internet
// (services/offlineWrites.js). Only for the team: a visitor's page keeps nothing, as before.
const keepsData = typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
  && (/^\/crm($|\/)/.test(window.location.pathname) || Boolean(deviceOwner()));
const CACHE_BYTES = 200 * 1024 * 1024;

// Does this browser really keep it? (some private windows refuse, and Firestore then quietly uses memory)
let durable = Promise.resolve(false);
const probeStorage = () => new Promise((resolve) => {
  try {
    const req = indexedDB.open('oneline-offline-probe', 1);
    req.onsuccess = () => { req.result.close(); resolve(true); };
    req.onerror = () => resolve(false);
  } catch { resolve(false); }
});
/** Resolves true when changes made here survive closing the page */
export const isDurable = () => durable;

try {
  if (isFirebaseConfigured()) {
    // Signed out, or another person signed in: erase the last person's copy before anything opens it
    if (typeof indexedDB !== 'undefined' && takeWipe()) indexedDB.deleteDatabase(`firestore/[DEFAULT]/${firebaseConfig.projectId}/main`);
    app = initializeApp(firebaseConfig);
    // App Check (anti-spam for public forms): active only when VITE_RECAPTCHA_SITE_KEY (a reCAPTCHA
    // Enterprise site key — classic v3 keys are deprecated) is set. With it on, turn on "Enforce" for Firestore in Firebase Console → App Check, so
    // scripts that skip the site can no longer write leads/requests directly.
    const appCheckKey = import.meta.env?.VITE_RECAPTCHA_SITE_KEY;
    if (appCheckKey && typeof window !== 'undefined' && !useEmulators) {
      if (import.meta.env?.DEV) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
      initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckKey), isTokenAutoRefreshEnabled: true });
    }
    // Cypress proxies the browser's traffic, which breaks Firestore's streaming channel; long polling
    // goes through it. Test builds only — production keeps the default transport.
    const settings = {
      ...(useEmulators ? { experimentalForceLongPolling: true } : {}),
      ...(keepsData ? { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: CACHE_BYTES }) } : {})
    };
    db = Object.keys(settings).length ? initializeFirestore(app, settings) : getFirestore(app);
    if (keepsData) {
      durable = probeStorage();
      durable.then(setOfflineReady);
    }
    auth = getAuth(app);
    if (useEmulators) {
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    }
    console.log('✅ Firebase connected successfully — بيانات العملاء ستُخزن في السحابة.');
  } else {
    console.warn('⚠️ Firebase not configured — using localStorage fallback. Update src/firebase.js with your project keys.');
  }
} catch (error) {
  console.error('❌ Firebase initialization error:', error);
}

export { db, auth };
export default app;
