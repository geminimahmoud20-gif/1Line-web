// =============================================================
//  Working in the CRM without internet: what this device remembers about the team member who uses it.
//    • After an online sign-in: who they are, their role, and a one-way check of the password (PBKDF2, random salt),
//      so the lock screen can open again with no connection. The password itself is never stored.
//    • Good for OFFLINE_DAYS since the server last confirmed the account; then it needs the internet once.
//      The general manager's own device has no such limit (the owner's decision, December 2026).
//    • Locking keeps the Firebase session and the saved data; signing out erases them (markWipe → firebase.js).
//  This is a screen lock: the browser keeps the clients' copy unencrypted, as with any site's offline data.
//  No Firebase imports: the login screen and the lead form use it before the SDK loads. tests/unit/offline-session.test.mjs
// =============================================================
import { clearJournal } from './syncJournal.js';

export const OFFLINE_DAYS = 7;
const DAY = 86_400_000;
const DEVICE_KEY = 'oneline_crm_device';
export const LOCK_KEY = 'oneline_crm_locked';
export const WIPE_KEY = 'oneline_crm_wipe';
const ITERATIONS = 310_000;
const CLAIMS = ['role', 'admin', 'staff', 'desk', 'perms'];

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
const drop = (k) => { try { localStorage.removeItem(k); } catch { /* storage unavailable */ } };

const readDevice = () => { try { return JSON.parse(get(DEVICE_KEY) || 'null'); } catch { return null; } };
const writeDevice = (d) => put(DEVICE_KEY, JSON.stringify(d));
const cleanEmail = (e) => String(e || '').trim().toLowerCase();

export const offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// ── The saved copy of the data (firebase.js) really survives closing the page ──
let ready = false;
export const setOfflineReady = (v) => { ready = Boolean(v); };
export const isOfflineReady = () => ready;

const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

/** After an online sign-in: this device can be opened again with the same password when there is no internet */
export async function rememberPassword({ uid, email, password }, iterations = ITERATIONS) {
  if (!uid || !password || !globalThis.crypto?.subtle) return false;
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await derive(password, salt, iterations);
    const known = readDevice();
    return writeDevice({ ...(known?.uid === uid ? known : {}), uid, email: cleanEmail(email), salt: b64(salt), hash: b64(hash), iterations });
  } catch {
    return false;
  }
}

/** The account's role as the server last gave it. confirmedAt: when that token was issued (ms) */
export function rememberClaims(uid, claims, confirmedAt) {
  if (!uid || !claims?.role && claims?.admin !== true) return;
  const known = readDevice();
  if (known?.uid && known.uid !== uid) return; // another person's device record: replaced at sign-in, not here
  const kept = Object.fromEntries(CLAIMS.filter((k) => claims[k] !== undefined).map((k) => [k, claims[k]]));
  const next = { ...known, uid, claims: kept, confirmedAt: Math.max(Number(known?.confirmedAt) || 0, Number(confirmedAt) || 0) };
  if (JSON.stringify(next) !== JSON.stringify(known)) writeDevice(next);
}

const isGeneralManager = (claims) => claims?.admin === true || ['admin', 'super_admin'].includes(claims?.role);
const fresh = (d, now) => Boolean(d?.confirmedAt) && (isGeneralManager(d.claims) || inTime(d, now));
const inTime = (d, now) => now - d.confirmedAt <= OFFLINE_DAYS * DAY && d.confirmedAt - now <= DAY;

/** The remembered role while the server can't be asked, or null (never signed in here, or too long ago) */
export function offlineClaims(uid, now = Date.now()) {
  const d = readDevice();
  return d?.uid === uid && d.claims && fresh(d, now) ? d.claims : null;
}

/** { ok, uid } or { ok: false, reason: 'no-device' | 'expired' | 'wrong' } */
export async function checkPasswordOffline(email, password, now = Date.now()) {
  const d = readDevice();
  if (!d?.hash || !d.claims || d.email !== cleanEmail(email)) return { ok: false, reason: 'no-device' };
  if (!fresh(d, now)) return { ok: false, reason: 'expired' };
  const got = await derive(password, unb64(d.salt), d.iterations);
  const want = unb64(d.hash);
  let diff = got.length ^ want.length;
  for (let i = 0; i < want.length; i += 1) diff |= got[i] ^ want[i];
  return diff === 0 ? { ok: true, uid: d.uid } : { ok: false, reason: 'wrong' };
}

export const deviceOwner = () => { const d = readDevice(); return d?.uid ? { uid: d.uid, email: d.email || '' } : null; };
export const canUnlockOffline = () => Boolean(readDevice()?.hash);

export const isLocked = () => get(LOCK_KEY) === '1';
export const lockDevice = () => put(LOCK_KEY, '1');
export const unlockDevice = () => drop(LOCK_KEY);

/** Forget this device's member and have the saved data erased when the next page opens */
export function markWipe() {
  drop(DEVICE_KEY);
  drop(LOCK_KEY);
  clearJournal();
  put(WIPE_KEY, '1');
}
export function takeWipe() {
  if (get(WIPE_KEY) !== '1') return false;
  drop(WIPE_KEY);
  return true;
}
